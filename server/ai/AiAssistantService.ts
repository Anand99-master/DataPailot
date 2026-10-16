import { getGeminiClient, isGeminiConfigured, generateContentWithFallback } from './geminiClient';
import { AiProviderService } from './AiProviderService';
import { SchemaContextService, TableSchemaContext } from './SchemaContextService';
import { SchemaValidator } from './SchemaValidator';
import { QuerySafetyValidator } from '../database/QuerySafetyValidator';
import { SqlValidationPipeline } from './SqlValidationPipeline';
import { SqlRepairEngine } from './SqlRepairEngine';
import { ConnectionManager } from '../database/ConnectionManager';
import { Logger } from '../utils/logger';
import { IntentClassificationService, AiIntentType } from './IntentClassificationService';
import { UnifiedDataLayer } from '../import/UnifiedDataLayer';
import { AiCleaningService } from './AiCleaningService';
import { AiResponseParser } from './AiResponseParser';
import {
  AiTimeoutError,
  AI_TIMEOUT_USER_MESSAGE,
  getAiRequestTimeoutMs,
  isAiTimeoutError,
  isComplexAnalyticalQuestion
} from './AiTimeoutService';
import {
  AiPipelineTimingInstrumenter,
  AiPipelineTimingReport
} from './AiPipelineTimingInstrumenter';
import { ImportedDataset } from '../../src/types/import';
import {
  AnalyticalIntentDetector,
  AnalyticalIntentResult,
  AnalyticalIntentType
} from './AnalyticalIntentDetector';

export class AiCancellationError extends Error {
  public readonly isCancelled = true;
  constructor(message = 'The AI operation was cancelled.') {
    super(message);
    this.name = 'AiCancellationError';
  }
}

export class AiCancellationRegistry {
  private static tokens = new Map<string, { isCancelled: boolean }>();

  public static register(id: string): { isCancelled: boolean } {
    const token = { isCancelled: false };
    this.tokens.set(id, token);
    return token;
  }

  public static cancel(id: string): boolean {
    const token = this.tokens.get(id);
    if (token) {
      token.isCancelled = true;
      return true;
    }
    return false;
  }

  public static isCancelled(id: string): boolean {
    const token = this.tokens.get(id);
    return Boolean(token?.isCancelled);
  }

  public static unregister(id: string): void {
    this.tokens.delete(id);
  }
}

export type AiSourceType = 'CONNECTED_DATABASE' | 'IMPORTED_DATASET';

export interface SqlGenerationRequest {
  question: string;
  sessionId: string;
  selectedTable?: { schema: string; name: string };
  sourceType?: AiSourceType;
  datasetId?: string;
  conversationHistory?: {
    role: 'user' | 'assistant';
    content: string;
    sql?: string;
  }[];
  timeoutMs?: number;
  correlationId?: string;
  executeImmediately?: boolean;
  cancellationToken?: { isCancelled: boolean };
}

export interface SqlGenerationResponse {
  understanding: string;
  sql: string;
  tablesUsed: string[];
  explanation: string;
  analyticalPlan?: string[];
  assumptions: string[];
  warnings: string[];
  clarificationNeeded?: boolean;
  clarificationQuestion?: string;
  clarificationOptions?: string[];
  validationPassed: boolean;
  intent?: AiIntentType;
  analyticalIntent?: AnalyticalIntentResult;
  sourceType?: AiSourceType;
  conversationalResponse?: string;
  qualityIssues?: any[];
  cleaningRecommendations?: any[];
  wasRepaired?: boolean;
  originalSql?: string;
  repairDetails?: string;
  dialect?: string;
  isTimeout?: boolean;
  isCancelled?: boolean;
  executionResult?: {
    columns: { name: string; type?: string }[];
    rows: any[];
    rowCount: number;
    executionTimeMs: number;
  };
  resultInsight?: ExplainResultsResponse;
  timingSummary?: AiPipelineTimingReport;
}

export interface ExplainSqlResponse {
  simpleExplanation: string;
  technicalExplanation: string;
  tablesUsed: string[];
  joins: string[];
  filters: string[];
  aggregations: string[];
  sortingAndGrouping: string[];
}

export interface ExplainResultsResponse {
  summary: string;
  keyInsights: string[];
  dataTrends: string[];
  rowCount: number;
}

export interface FixSqlErrorResponse {
  originalSql: string;
  errorMessage: string;
  suggestedSql: string;
  explanation: string;
  tablesUsed: string[];
  assumptions: string[];
  warnings: string[];
  validationPassed: boolean;
  wasRepaired?: boolean;
  repairDetails?: string;
}

function isCleaningOrAnalysisRequest(question: string): boolean {
  const norm = (question || '').toLowerCase();
  const cleaningTerms = [
    'clean', 'cleaning', 'cleanse', 'remediation', 'pipeline',
    'recommend', 'recommendation', 'recommendations', 'step', 'steps',
    'quality', 'profile', 'profiling', 'audit', 'health', 'issues', 'issue',
    'missing', 'null', 'nulls', 'impute', 'fill', 'empty',
    'duplicate', 'duplicates', 'dedup', 'deduplicate',
    'outlier', 'outliers', 'anomaly', 'anomalies',
    'casing', 'standardize', 'standardization', 'whitespace', 'trim',
    'convert', 'type', 'types', 'format', 'date format', 'inconsistent',
    'analyze this dataset', 'analyze dataset', 'deeply analyze', 'dataset analysis',
    'examine dataset', 'inspect dataset', 'what is wrong', 'data problem'
  ];
  return cleaningTerms.some(term => norm.includes(term));
}

export class AiAssistantService {
  /**
  * Formats AI/deterministic cleaning plan into clean, comprehensive markdown for the AI Assistant panel
  */
  private static formatCleaningPlanMarkdown(dataset: ImportedDataset, plan: any): string {
    const lines: string[] = [];
    lines.push(`### 📊 Dataset Overview & Health Analysis`);
    lines.push(`### 🧹 Dataset Health & AI Cleaning Analysis`);
    lines.push(`**Dataset**: \`${dataset.name}\` (${dataset.rowCount.toLocaleString()} rows, ${dataset.columns.length} columns, ${dataset.fileType || 'CSV'})\n`);
    lines.push(`- **Current Data Quality Score**: **${plan.currentDqScore || 100}/100**`);
    lines.push(`- **Estimated Score After Remediation**: **${plan.estimatedDqScore || 100}/100** (+${Math.max(0, (plan.estimatedDqScore || 100) - (plan.currentDqScore || 100))} pts)`);
    lines.push(`- **Total Recommendations**: **${plan.totalRecommendations || 0}** (${plan.highConfidenceCount || 0} High Confidence, ${plan.criticalIssuesCount || 0} Critical Issues)\n`);
    lines.push(`---`);
    lines.push(`\n### 🔍 Data Quality Profile Summary:`);
    // Duplicate rows
    const dupCount = plan.stats?.duplicatesCount || 0;
    lines.push(`- 👥 **Duplicate Rows**: ${dupCount > 0 ? `**${dupCount} duplicate rows** identified` : '✅ No duplicate rows'}`);

    // Missing values
    const missingCount = plan.stats?.missingValuesCount || 0;
    if (missingCount > 0) {
      if (Array.isArray(plan.stats?.missingBreakdown) && plan.stats.missingBreakdown.length > 0) {
        const breakdownStr = plan.stats.missingBreakdown.map((b: any) => `\`${b.column}\` (${b.count})`).join(', ');
        lines.push(`- ❓ **Missing Values**: **${missingCount} missing values detected** (${breakdownStr})`);
      } else {
        lines.push(`- ❓ **Missing Values**: **${missingCount} missing/null entries** detected`);
      }
    } else {
      lines.push(`- ❓ **Missing Values**: ✅ Complete records`);
    }

    // Inconsistent Text / Data Types
    const typeCount = plan.stats?.typeIssuesCount || 0;
    lines.push(`- 🔠 **Inconsistent Text / Data Types**: ${typeCount > 0 ? `**${typeCount} type / casing inconsistencies**` : '✅ Consistent typing'}`);

    // Date formatting
    const dateCount = plan.stats?.dateIssuesCount || 0;
    lines.push(`- 📅 **Date Formatting**: ${dateCount > 0 ? `**${dateCount} date format anomalies / invalid date strings**` : '✅ Standardized dates'}`);

    // Statistical Outliers (IQR)
    const outlierCount = plan.stats?.outliersCount || 0;
    lines.push(`- 📊 **Numeric Outliers (Statistical IQR)**: ${outlierCount > 0 ? `**${outlierCount} statistical outliers** detected` : '✅ Normal distributions'}`);

    // Domain & Numeric Rule Violations
    const numAnomalies = Array.isArray(plan.stats?.numericAnomalies) ? plan.stats.numericAnomalies : [];
    if (numAnomalies.length > 0) {
      lines.push(`- ⚠️ **Domain & Numeric Rule Violations**: ${numAnomalies.join('; ')}`);
    } else {
      lines.push(`- ⚠️ **Domain & Numeric Rule Violations**: ✅ No domain rule violations`);
    }
    lines.push(`\n---`);
    lines.push(`\n### 🛡️ Recommended Safe Cleaning Steps:\n`);

    if (Array.isArray(plan.recommendations) && plan.recommendations.length > 0) {
      plan.recommendations.forEach((rec: any, idx: number) => {
        lines.push(`${idx + 1}. **[${rec.priority || 'Medium'} Priority] ${rec.proposedTransformation || rec.transformationType}**`);
        lines.push(`   - **Target Column**: \`${rec.column || 'Dataset-level'}\` | **Confidence**: ${rec.confidence || 'High'} | **Risk**: ${rec.risk || 'Low'}`);
        lines.push(`   - **Issue**: ${rec.problem || 'Detected data quality anomaly.'}`);
        lines.push(`   - **Impact**: ${rec.why || 'Prevents reporting skew and query errors.'}`);
        lines.push(`   - **Remediation**: ${rec.whatCouldChange || 'Applies safe non-destructive transformation.'} *(Est. ~${rec.estimatedRowsAffected || 0} rows)*`);
        if (rec.sampleBefore && rec.sampleBefore.length > 0) {
          lines.push(`   - *Sample Before*: \`${rec.sampleBefore.slice(0, 3).join(', ')}\` → *Sample After*: \`${(rec.sampleAfter || []).slice(0, 3).join(', ')}\``);
        }
        lines.push('');
      });
    } else {
      lines.push(`✨ No urgent data quality issues detected. The dataset is in good condition for analysis.`);
    }

    lines.push(`\n💡 *You can apply and stage these remediation steps directly in the **Data Cleaning** workspace.*`);
    return lines.join('\n');
  }

  /**
   * Helper to locate previously generated valid SQL from conversation history
   */
  public static findPreservedSqlFromHistory(
    history?: Array<{ role: 'user' | 'assistant'; content: string; sql?: string }>
  ): string | null {
    if (!history || !Array.isArray(history)) return null;
    for (let i = history.length - 1; i >= 0; i--) {
      const item = history[i];
      if (item && item.sql && typeof item.sql === 'string' && item.sql.trim()) {
        return item.sql.trim();
      }
    }
    return null;
  }

  /**
  * Generates schema-aware read-only SQL or dataset cleaning recommendations from natural language
  */
  public static async generateSql(request: SqlGenerationRequest): Promise<SqlGenerationResponse> {
    const activeAiConfig = AiProviderService.getSanitizedConfig();
    const isComplex = isComplexAnalyticalQuestion(request.question);
    const resolvedTimeoutMs = request.timeoutMs || getAiRequestTimeoutMs({ isComplex });

    const instrumenter = new AiPipelineTimingInstrumenter({
      correlationId: request.correlationId,
      sessionId: request.sessionId,
      question: request.question,
      timeoutMs: resolvedTimeoutMs,
      provider: activeAiConfig.providerId,
      model: activeAiConfig.model
    });

    // 0. Intent Classification: check if message is CONVERSATIONAL, HELP, or AMBIGUOUS
    const classification = IntentClassificationService.classify(request.question);

    if (classification.intent === 'CONVERSATIONAL') {
      const timingSummary = instrumenter.finalize(true);
      return {
        understanding: classification.response || 'Hi! 👋 What would you like to analyze?',
        sql: '',
        tablesUsed: [],
        explanation: classification.response || 'Hi! 👋 What would you like to analyze?',
        assumptions: [],
        warnings: [],
        intent: 'CONVERSATIONAL',
        conversationalResponse: classification.response,
        validationPassed: true,
        timingSummary
      };
    }

    if (classification.intent === 'HELP') {
      const timingSummary = instrumenter.finalize(true);
      return {
        understanding: 'DataPilot Help',
        sql: '',
        tablesUsed: [],
        explanation: classification.response || 'Here is how to use DataPilot features.',
        assumptions: [],
        warnings: [],
        intent: 'HELP',
        conversationalResponse: classification.response,
        validationPassed: true,
        timingSummary
      };
    }

    if (classification.intent === 'AMBIGUOUS') {
      const timingSummary = instrumenter.finalize(true);
      return {
        understanding: request.question,
        sql: '',
        tablesUsed: [],
        explanation: classification.clarificationQuestion || 'Please clarify your request.',
        assumptions: [],
        warnings: [],
        clarificationNeeded: true,
        clarificationQuestion: classification.clarificationQuestion,
        clarificationOptions: classification.clarificationOptions || [],
        intent: 'AMBIGUOUS',
        validationPassed: true,
        timingSummary
      };
    }

    const checkCancelled = () => {
      if (
        request.cancellationToken?.isCancelled ||
        (request.correlationId && AiCancellationRegistry.isCancelled(request.correlationId))
      ) {
        throw new AiCancellationError('The AI operation was cancelled.');
      }
    };

    checkCancelled();

    // Lightweight analytical intent detection (Requirement 3)
    const analyticalIntent = AnalyticalIntentDetector.detect(request.question);

    try {
      // 1. Source Detection: Identify whether we have a CONNECTED_DATABASE or an IMPORTED_DATASET
      const udl = UnifiedDataLayer.getInstance();
    const adapter = ConnectionManager.getInstance().getAdapter(request.sessionId);
    const isDbConnected = Boolean(adapter && adapter.isConnected());
    const sessionDatasets = udl.getDatasets(request.sessionId);

    // If request explicitly specified CONNECTED_DATABASE, enforce database connection
    if (request.sourceType === 'CONNECTED_DATABASE') {
      if (!isDbConnected) {
        throw new Error('Database is not connected. Please connect to a database first to ask questions about your data.');
      }
    }

    // Resolve active imported dataset if applicable
    let activeImportedDataset: ImportedDataset | null = null;
    if (request.datasetId) {
      activeImportedDataset = udl.getDataset(request.sessionId, request.datasetId) ||
                             udl.findDataset(request.sessionId, request.datasetId);
    }
    if (!activeImportedDataset && request.selectedTable?.schema === 'imported') {
      activeImportedDataset = udl.findDataset(request.sessionId, request.selectedTable.name) ||
                             udl.getDatasetByTableName(request.sessionId, request.selectedTable.name);
    } else if (!activeImportedDataset && request.selectedTable?.name) {
      activeImportedDataset = udl.findDataset(request.sessionId, request.selectedTable.name) ||
                             udl.getDatasetByTableName(request.sessionId, request.selectedTable.name);
    }

    if (!activeImportedDataset && !isDbConnected && sessionDatasets.length > 0) {
      activeImportedDataset = sessionDatasets[0];
    }

    // If request explicitly specified IMPORTED_DATASET but no dataset was found
    if (request.sourceType === 'IMPORTED_DATASET' && !activeImportedDataset && sessionDatasets.length === 0) {
      throw new Error('No imported dataset found. Please import a dataset first to ask questions about your data.');
    }

    // If neither connected database nor imported dataset is present
    if (!isDbConnected && !activeImportedDataset && sessionDatasets.length === 0) {
      throw new Error('Database is not connected. Please connect to a database first to ask questions about your data.');
    }

    // 2. IMPORTED_DATASET SOURCE MODE (when dataset is target or when not connected to DB)
    if (request.sourceType === 'IMPORTED_DATASET' || activeImportedDataset || (!isDbConnected && sessionDatasets.length > 0)) {
      const targetDataset = activeImportedDataset || sessionDatasets[0];
      const isCleaningAnalysis = isCleaningOrAnalysisRequest(request.question);

      // 2A: Imported dataset cleaning & quality recommendations request (NO SQL required)
      if (isCleaningAnalysis) {
        try {
          const plan = await AiCleaningService.analyzeDataset(request.sessionId, targetDataset.datasetId);
          const explanationMarkdown = this.formatCleaningPlanMarkdown(targetDataset, plan);

          return {
            understanding: `Dataset Cleaning Analysis & Remediation Plan for "${targetDataset.name}" (${targetDataset.rowCount.toLocaleString()} rows, ${targetDataset.columns.length} columns)`,
            sql: '',
            tablesUsed: [targetDataset.name || targetDataset.tableName],
            explanation: explanationMarkdown,
            assumptions: [
              `Full dataset profile analyzed (${targetDataset.rowCount.toLocaleString()} rows, ${targetDataset.columns.length} columns)`,
              `${plan.stats?.missingValuesCount || 0} missing values and ${plan.stats?.duplicatesCount || 0} duplicate rows evaluated across full dataset`,
              `Recommendations provide non-destructive transformations`
            ],
            warnings: (plan.criticalIssuesCount || 0) > 0
              ? [`Found ${plan.criticalIssuesCount} critical data quality issues requiring remediation.`]
              : [],
            validationPassed: true,
            intent: 'DATASET_ANALYSIS',
            sourceType: 'IMPORTED_DATASET',
            qualityIssues: ((targetDataset.profile?.issues && targetDataset.profile.issues.length > 0)
              ? targetDataset.profile.issues
              : (plan.recommendations || []).map((r: any) => ({
                  severity: r.priority === 'Critical' ? 'Critical' : 'Medium',
                  column: r.column || 'General',
                  issue: r.problem || 'Quality issue',
                  affectedRowCount: r.estimatedRowsAffected || 0,
                  recommendedAction: r.proposedTransformation || 'Clean data'
                }))
            ).map((i: any) => ({
              severity: i.severity || 'Medium',
              column: i.column || 'General',
              issue: i.issue || i.description || i.problem || 'Quality issue',
              affectedRowCount: i.affectedRowCount || i.affectedRows || 0,
              recommendedAction: i.recommendedAction || i.proposedTransformation || 'Clean data'
            })),
            cleaningRecommendations: (plan.recommendations || []).map((r: any) => ({
              id: r.id || `rec_${Date.now()}`,
              category: r.category || (r.transformationType ? r.transformationType.toLowerCase() : 'general'),
              priority: r.priority || 'Medium',
              problem: r.problem || 'Data quality issue',
              proposedTransformation: r.proposedTransformation || r.transformationType || 'Clean column',
              confidence: r.confidence || 'High',
              estimatedRowsAffected: r.estimatedRowsAffected || 0,
              column: r.column,
              transformationType: r.transformationType,
              risk: r.risk || 'Low',
              why: r.why || '',
              whatCouldChange: r.whatCouldChange || '',
              sampleBefore: r.sampleBefore,
              sampleAfter: r.sampleAfter
            }))
          };
        } catch (err: any) {
          Logger.warn('Dataset cleaning analysis encountered an issue, producing profile summary:', { error: String(err) });
          return {
            understanding: `Data Summary for "${targetDataset.name}" (${targetDataset.rowCount.toLocaleString()} rows, ${targetDataset.columns.length} columns)`,
            sql: '',
            tablesUsed: [targetDataset.name || targetDataset.tableName],
            explanation: `### 📊 Dataset Overview: **${targetDataset.name}**\n\n- **Total Rows**: ${targetDataset.rowCount.toLocaleString()}\n- **Total Columns**: ${targetDataset.columns.length}\n- **Format**: ${targetDataset.fileType || 'Imported'}\n- **Columns**: ${targetDataset.columns.map(c => `\`${c.name}\` (${c.dataType})`).join(', ')}\n\n💡 *Use the Data Cleaning tab to configure automated transformation steps.*`,
            assumptions: [`Profile built from full dataset metadata`],
            warnings: [],
            validationPassed: true,
            intent: 'DATASET_ANALYSIS',
            sourceType: 'IMPORTED_DATASET'
          };
        }
      }

      // 2B: Imported dataset analytical SQL query (SQLite in UnifiedDataLayer)
      if (!AiProviderService.isConfigured()) {
        const activeConfig = AiProviderService.getSanitizedConfig();
        throw new Error(
          `AI service is not configured for provider '${activeConfig.providerName}'. Please configure an API key in the AI Provider Settings panel.`
        );
      }

      instrumenter.startStage('context_schema_prep', 'CONTEXT_BUILD');
      const schemaContext = SchemaContextService.buildContextForDatasets(
        sessionDatasets.length > 0 ? sessionDatasets : [targetDataset],
        request.question,
        request.selectedTable
      );
      instrumenter.endStage('context_schema_prep', {
        tableCount: schemaContext.tables.length,
        contextCharLength: schemaContext.formattedPromptContext.length
      });
      instrumenter.setSchemaStats({
        tableCount: schemaContext.tables.length,
        contextCharLength: schemaContext.formattedPromptContext.length,
        omittedTablesCount: schemaContext.omittedTablesCount
      });

      let currentAttempt = 0;
      let retryFeedback = '';

      while (currentAttempt < 2) {
        currentAttempt++;

        instrumenter.startStage('prompt_construction', 'CONTEXT_BUILD');
        const prompt = this.buildSqlGenerationPrompt(
          request.question,
          schemaContext.formattedPromptContext,
          'SQLite',
          request.conversationHistory,
          retryFeedback
        );
        instrumenter.endStage('prompt_construction');
        instrumenter.setPromptStats(prompt);

        const isComplex = isComplexAnalyticalQuestion(request.question, schemaContext);
        let response: any;
        instrumenter.recordInstant('provider_request_start', 'PROVIDER_WAIT');
        instrumenter.startStage('full_provider_response', 'PROVIDER_WAIT');
        try {
          response = await generateContentWithFallback({
            contents: prompt,
            config: {
              temperature: 0.1,
              responseMimeType: 'application/json'
            },
            timeoutMs: request.timeoutMs,
            isComplex
          });
          instrumenter.recordInstant('time_to_first_chunk', 'PROVIDER_WAIT');
          instrumenter.endStage('full_provider_response', { modelUsed: response.modelUsed });
        } catch (genErr: any) {
          instrumenter.endStage('full_provider_response', { error: String(genErr?.message || genErr) });
          if (isAiTimeoutError(genErr)) {
            Logger.warn('AI SQL generation timed out for imported dataset', {
              question: request.question,
              error: String(genErr?.message || genErr)
            });

            const timingSummary = instrumenter.finalize(false, genErr);

            // Requirement 8: Preserve any valid SQL already generated before a timeout
            const preservedSql = this.findPreservedSqlFromHistory(request.conversationHistory);
            if (preservedSql) {
              return {
                understanding: request.question,
                sql: preservedSql,
                tablesUsed: [targetDataset.tableName],
                explanation: AI_TIMEOUT_USER_MESSAGE,
                assumptions: ['Preserved previously generated valid SQL from conversation history before timeout'],
                warnings: [AI_TIMEOUT_USER_MESSAGE],
                validationPassed: true,
                dialect: 'sqlite',
                isTimeout: true,
                timingSummary
              };
            }

            const deterministicQuery = this.buildDeterministicQueryFallback(request.question, schemaContext);
            if (deterministicQuery) {
              return {
                ...deterministicQuery,
                warnings: [...deterministicQuery.warnings, AI_TIMEOUT_USER_MESSAGE],
                isTimeout: true,
                timingSummary
              };
            }

            return {
              understanding: request.question,
              sql: '',
              tablesUsed: [],
              explanation: AI_TIMEOUT_USER_MESSAGE,
              assumptions: [],
              warnings: [AI_TIMEOUT_USER_MESSAGE],
              validationPassed: false,
              dialect: 'sqlite',
              isTimeout: true,
              timingSummary
            };
          }

          const deterministicQuery = this.buildDeterministicQueryFallback(request.question, schemaContext);
          if (deterministicQuery) {
            const timingSummary = instrumenter.finalize(true);
            return {
              ...deterministicQuery,
              timingSummary
            };
          }
          instrumenter.finalize(false, genErr);
          throw genErr;
        }

        const responseText = response.text || '';
        instrumenter.startStage('json_parsing', 'JSON_PARSE');
        const parseResult = AiResponseParser.parseSqlResponse(responseText, {
          question: request.question,
          defaultDialect: 'SQLite'
        });
        instrumenter.endStage('json_parsing', { wasRepaired: parseResult.repaired });
        const parsed = parseResult.data;

        if (parsed.clarificationNeeded) {
          const timingSummary = instrumenter.finalize(true);
          return {
            understanding: parsed.understanding || request.question,
            sql: '',
            tablesUsed: [],
            explanation: parsed.explanation || 'Clarification needed.',
            assumptions: [],
            warnings: parsed.warnings || [],
            clarificationNeeded: true,
            clarificationQuestion: parsed.clarificationQuestion || 'Could you clarify which column you would like to analyze?',
            clarificationOptions: Array.isArray(parsed.clarificationOptions) ? parsed.clarificationOptions : [],
            validationPassed: true,
            timingSummary
          };
        }

        instrumenter.startStage('sql_extraction', 'JSON_PARSE');
        const generatedSql = (parsed.sql || '').trim();
        instrumenter.endStage('sql_extraction', { hasSql: Boolean(generatedSql), length: generatedSql.length });

        if (!generatedSql) {
          const timingSummary = instrumenter.finalize(false);
          return {
            understanding: parsed.understanding || request.question,
            sql: '',
            tablesUsed: [],
            explanation: parsed.explanation || 'Cannot formulate query with available dataset columns.',
            assumptions: parsed.assumptions || [],
            warnings: parsed.warnings && parsed.warnings.length > 0
              ? parsed.warnings
              : ['The dataset does not contain the required fields.'],
            validationPassed: false,
            timingSummary
          };
        }

        instrumenter.startStage('sql_validation', 'SQL_VALIDATION');
        const pipelineResult = SqlValidationPipeline.validateAndRepair(
          generatedSql,
          'SQLite',
          schemaContext.tables,
          { autoRepair: true }
        );
        instrumenter.endStage('sql_validation', { isValid: pipelineResult.isValid });

        instrumenter.startStage('sql_repair', 'SQL_VALIDATION');
        instrumenter.endStage('sql_repair', {
          wasRepaired: pipelineResult.wasRepaired,
          repairDetails: pipelineResult.repairDetails
        });

        let executionResult: { columns: { name: string; type?: string }[]; rows: any[]; rowCount: number; executionTimeMs: number } | undefined;
        let resultInsight: ExplainResultsResponse | undefined;

        instrumenter.startStage('db_execution', 'SQL_EXECUTION');
        if (request.executeImmediately && pipelineResult.isValid) {
          try {
            const execStart = Date.now();
            const queryRes = await udl.executeQuery(request.sessionId, pipelineResult.sql);
            const execDurationMs = Date.now() - execStart;
            executionResult = {
              columns: queryRes.columns || [],
              rows: queryRes.rows || [],
              rowCount: queryRes.rowCount !== undefined ? queryRes.rowCount : (queryRes.rows ? queryRes.rows.length : 0),
              executionTimeMs: execDurationMs
            };
            instrumenter.endStage('db_execution', { executed: true, success: true, rowCount: executionResult.rowCount });
          } catch (execErr: any) {
            instrumenter.endStage('db_execution', { executed: true, success: false, error: String(execErr?.message || execErr) });
          }
        } else {
          instrumenter.endStage('db_execution', { executed: false, status: 'prepared_for_execution' });
        }

        checkCancelled();

        instrumenter.startStage('insight_generation', 'INSIGHT_GENERATION');
        if (executionResult && executionResult.rows && executionResult.rows.length > 0) {
          try {
            resultInsight = await this.generateResultInsight(
              pipelineResult.sql,
              executionResult.columns,
              executionResult.rows,
              executionResult.rowCount,
              executionResult.executionTimeMs,
              parsed.analyticalPlan
            );
          } catch (insightErr) {
            resultInsight = this.buildDeterministicResultSummary(
              pipelineResult.sql,
              executionResult.columns,
              executionResult.rows,
              executionResult.rowCount,
              executionResult.executionTimeMs
            );
          }
        }
        instrumenter.endStage('insight_generation', {
          hasInsight: Boolean(resultInsight),
          rowCount: executionResult ? executionResult.rowCount : 0
        });

        if (!pipelineResult.isValid) {
          if (currentAttempt < 2) {
            retryFeedback = `VALIDATION REJECTION: ${pipelineResult.errors.join('; ')}. Generate valid SQLite read-only SQL matching verified dataset columns.`;
            continue;
          } else {
            const timingSummary = instrumenter.finalize(false);
            return {
              understanding: parsed.understanding || request.question,
              sql: generatedSql,
              tablesUsed: parsed.tablesUsed || [],
              explanation: parsed.explanation || '',
              analyticalPlan: parsed.analyticalPlan,
              assumptions: parsed.assumptions || [],
              warnings: pipelineResult.errors.length > 0 ? pipelineResult.errors : ['SQL validation failed'],
              validationPassed: false,
              dialect: 'sqlite',
              timingSummary
            };
          }
        }

        instrumenter.startStage('final_response_construction', 'OTHER');
        const effectiveSql = pipelineResult.sql;
        const tablesUsed = pipelineResult.relations.physicalTables.length > 0
          ? pipelineResult.relations.physicalTables
          : (Array.isArray(parsed.tablesUsed) && parsed.tablesUsed.length > 0 ? parsed.tablesUsed : [targetDataset.tableName]);

        const responseObj: SqlGenerationResponse = {
          understanding: parsed.understanding || request.question,
          sql: effectiveSql,
          tablesUsed,
          explanation: parsed.explanation || (parsed.analyticalPlan && parsed.analyticalPlan.length > 0 ? parsed.analyticalPlan.join('\n') : 'Generated read-only query matching your dataset question.'),
          analyticalPlan: parsed.analyticalPlan,
          analyticalIntent,
          assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions : [],
          warnings: Array.isArray(parsed.warnings) ? [...parsed.warnings, ...pipelineResult.warnings] : pipelineResult.warnings,
          validationPassed: true,
          wasRepaired: pipelineResult.wasRepaired,
          originalSql: pipelineResult.originalSql,
          repairDetails: pipelineResult.repairDetails,
          dialect: 'sqlite',
          executionResult,
          resultInsight
        };
        instrumenter.endStage('final_response_construction');
        responseObj.timingSummary = instrumenter.finalize(true);
        return responseObj;
      }

      throw new Error('Could not generate a valid query matching the dataset schema.');
    }

    // 3. CONNECTED_DATABASE SOURCE MODE: Check AI configuration
    if (!AiProviderService.isConfigured()) {
      const activeConfig = AiProviderService.getSanitizedConfig();
      throw new Error(
        `AI service is not configured for provider '${activeConfig.providerName}'. Please configure an API key in the AI Provider Settings panel.`
      );
    }

    if (!adapter || !adapter.isConnected()) {
      throw new Error('Database is not connected. Please connect to a database first to ask questions about your data.');
    }

    // Retrieve verified schema context from the live database
    instrumenter.startStage('context_schema_prep', 'CONTEXT_BUILD');
    const schemaStartTime = Date.now();
    const schemaContext = await SchemaContextService.buildContext(
      adapter,
      request.question,
      request.selectedTable
    );
    const schemaDurationMs = Date.now() - schemaStartTime;
    instrumenter.endStage('context_schema_prep', {
      tableCount: schemaContext.tables.length,
      contextCharLength: schemaContext.formattedPromptContext.length,
      omittedTablesCount: schemaContext.omittedTablesCount,
      databaseType: schemaContext.databaseType,
      durationMs: schemaDurationMs
    });
    instrumenter.setSchemaStats({
      tableCount: schemaContext.tables.length,
      contextCharLength: schemaContext.formattedPromptContext.length,
      omittedTablesCount: schemaContext.omittedTablesCount
    });

    Logger.info('AI schema context constructed for connected database', {
      sessionId: request.sessionId,
      dialect: schemaContext.databaseType,
      tableCount: schemaContext.tables.length,
      durationMs: schemaDurationMs
    });

    if (schemaContext.tables.length === 0) {
      const timingSummary = instrumenter.finalize(false);
      return {
        understanding: 'Database schema contains no accessible tables.',
        sql: '',
        tablesUsed: [],
        explanation: 'No tables were found in the connected database.',
        assumptions: [],
        warnings: ['Database has no accessible user tables.'],
        validationPassed: false,
        timingSummary
      };
    }

    // Maximum 2 attempts (initial + 1 schema/safety retry if needed)
    let currentAttempt = 0;
    let retryFeedback = '';

    while (currentAttempt < 2) {
      currentAttempt++;

      instrumenter.startStage('prompt_construction', 'CONTEXT_BUILD');
      const prompt = this.buildSqlGenerationPrompt(
        request.question,
        schemaContext.formattedPromptContext,
        schemaContext.databaseType,
        request.conversationHistory,
        retryFeedback
      );
      instrumenter.endStage('prompt_construction');
      instrumenter.setPromptStats(prompt);

      const aiStartTime = Date.now();
      let response: { text: string; modelUsed?: string };
      const isComplex = isComplexAnalyticalQuestion(request.question, schemaContext);
      instrumenter.recordInstant('provider_request_start', 'PROVIDER_WAIT');
      instrumenter.startStage('full_provider_response', 'PROVIDER_WAIT');

      try {
        response = await generateContentWithFallback({
          contents: prompt,
          config: {
            temperature: 0.1, // low temperature for precise SQL generation
            responseMimeType: 'application/json'
          },
          timeoutMs: request.timeoutMs,
          isComplex
        });
        instrumenter.recordInstant('time_to_first_chunk', 'PROVIDER_WAIT');
        instrumenter.endStage('full_provider_response', { modelUsed: response.modelUsed });
      } catch (genErr: any) {
        instrumenter.endStage('full_provider_response', { error: String(genErr?.message || genErr) });
        if (isAiTimeoutError(genErr)) {
          Logger.warn('AI request timed out during connected database SQL generation', {
            question: request.question,
            dialect: schemaContext.databaseType,
            error: String(genErr?.message || genErr)
          });

          const timingSummary = instrumenter.finalize(false, genErr);

          // Requirement 8: Preserve any valid SQL already generated before a timeout.
          const preservedSql = this.findPreservedSqlFromHistory(request.conversationHistory);
          if (preservedSql) {
            return {
              understanding: request.question,
              sql: preservedSql,
              tablesUsed: [],
              explanation: AI_TIMEOUT_USER_MESSAGE,
              assumptions: ['Preserved previously generated valid SQL from conversation history before timeout'],
              warnings: [AI_TIMEOUT_USER_MESSAGE],
              validationPassed: true,
              dialect: schemaContext.databaseType,
              isTimeout: true,
              timingSummary
            };
          }

          // Deterministic fallback for common questions if available
          const deterministicQuery = this.buildDeterministicQueryFallback(request.question, schemaContext);
          if (deterministicQuery) {
            return {
              ...deterministicQuery,
              warnings: [...deterministicQuery.warnings, AI_TIMEOUT_USER_MESSAGE],
              isTimeout: true,
              timingSummary
            };
          }

          return {
            understanding: request.question,
            sql: '',
            tablesUsed: [],
            explanation: AI_TIMEOUT_USER_MESSAGE,
            assumptions: [],
            warnings: [AI_TIMEOUT_USER_MESSAGE],
            validationPassed: false,
            dialect: schemaContext.databaseType,
            isTimeout: true,
            timingSummary
          };
        }

        // Deterministic fallback for common questions if AI call encounters deadline/quota limit
        const deterministicQuery = this.buildDeterministicQueryFallback(request.question, schemaContext);
        if (deterministicQuery) {
          const timingSummary = instrumenter.finalize(true);
          Logger.warn('External AI call failed with deadline/quota, using verified schema query fallback', {
            question: request.question,
            dialect: schemaContext.databaseType,
            error: String(genErr?.message || genErr)
          });
          return {
            ...deterministicQuery,
            timingSummary
          };
        }
        instrumenter.finalize(false, genErr);
        throw genErr;
      }
      const aiDurationMs = Date.now() - aiStartTime;
      Logger.info('AI SQL generation completed by provider', {
        sessionId: request.sessionId,
        modelUsed: response.modelUsed,
        durationMs: aiDurationMs
      });

      const responseText = (response.text || '').trim();
      instrumenter.startStage('json_parsing', 'JSON_PARSE');
      const parseResult = AiResponseParser.parseSqlResponse(responseText, {
        question: request.question,
        defaultDialect: schemaContext.databaseType
      });
      instrumenter.endStage('json_parsing', { wasRepaired: parseResult.repaired });
      const parsed = parseResult.data;

      // Check if clarification is needed
      if (parsed.clarificationNeeded) {
        const timingSummary = instrumenter.finalize(true);
        return {
          understanding: parsed.understanding || request.question,
          sql: '',
          tablesUsed: [],
          explanation: parsed.explanation || 'Clarification needed.',
          assumptions: [],
          warnings: parsed.warnings || [],
          clarificationNeeded: true,
          clarificationQuestion: parsed.clarificationQuestion || 'Could you clarify which metric you would like to analyze?',
          clarificationOptions: Array.isArray(parsed.clarificationOptions) ? parsed.clarificationOptions : [],
          validationPassed: true,
          timingSummary
        };
      }

      instrumenter.startStage('sql_extraction', 'JSON_PARSE');
      const generatedSql = (parsed.sql || '').trim();
      instrumenter.endStage('sql_extraction', { hasSql: Boolean(generatedSql), length: generatedSql.length });

      // Check if the model determined required fields are missing
      if (!generatedSql) {
        const timingSummary = instrumenter.finalize(false);
        return {
          understanding: parsed.understanding || request.question,
          sql: '',
          tablesUsed: [],
          explanation: parsed.explanation || 'Cannot formulate query with available schema.',
          assumptions: parsed.assumptions || [],
          warnings: parsed.warnings || [
            'I cannot calculate this reliably because the connected database does not contain the required fields.'
          ],
          validationPassed: false,
          timingSummary
        };
      }

      // Safety, Dialect, Compound Structural, and Schema Validation Pipeline with Auto-Repair
      instrumenter.startStage('sql_validation', 'SQL_VALIDATION');
      const pipelineResult = SqlValidationPipeline.validateAndRepair(
        generatedSql,
        schemaContext.databaseType,
        schemaContext.tables,
        { autoRepair: true }
      );
      instrumenter.endStage('sql_validation', { isValid: pipelineResult.isValid });

      instrumenter.startStage('sql_repair', 'SQL_VALIDATION');
      instrumenter.endStage('sql_repair', {
        wasRepaired: pipelineResult.wasRepaired,
        repairDetails: pipelineResult.repairDetails
      });

      let executionResult: { columns: { name: string; type?: string }[]; rows: any[]; rowCount: number; executionTimeMs: number } | undefined;
      let resultInsight: ExplainResultsResponse | undefined;

      instrumenter.startStage('db_execution', 'SQL_EXECUTION');
      if (request.executeImmediately && pipelineResult.isValid && adapter) {
        try {
          const execStart = Date.now();
          const queryResult = await adapter.executeReadOnlyQuery(pipelineResult.sql);
          const execDurationMs = Date.now() - execStart;
          executionResult = {
            columns: queryResult.columns || [],
            rows: queryResult.rows || [],
            rowCount: queryResult.rowCount !== undefined ? queryResult.rowCount : (queryResult.rows ? queryResult.rows.length : 0),
            executionTimeMs: execDurationMs
          };
          instrumenter.endStage('db_execution', { executed: true, success: true, rowCount: executionResult.rowCount });
        } catch (execErr: any) {
          instrumenter.endStage('db_execution', { executed: true, success: false, error: String(execErr?.message || execErr) });
        }
      } else {
        instrumenter.endStage('db_execution', { executed: false, status: 'prepared_for_execution' });
      }

      checkCancelled();

      instrumenter.startStage('insight_generation', 'INSIGHT_GENERATION');
      if (executionResult && executionResult.rows && executionResult.rows.length > 0) {
        try {
          resultInsight = await this.generateResultInsight(
            pipelineResult.sql,
            executionResult.columns,
            executionResult.rows,
            executionResult.rowCount,
            executionResult.executionTimeMs,
            parsed.analyticalPlan
          );
        } catch (insightErr) {
          resultInsight = this.buildDeterministicResultSummary(
            pipelineResult.sql,
            executionResult.columns,
            executionResult.rows,
            executionResult.rowCount,
            executionResult.executionTimeMs
          );
        }
      }
      instrumenter.endStage('insight_generation', {
        hasInsight: Boolean(resultInsight),
        rowCount: executionResult ? executionResult.rowCount : 0
      });

      if (!pipelineResult.isValid) {
        if (currentAttempt < 2) {
          retryFeedback = `VALIDATION REJECTION: ${pipelineResult.errors.join('; ')}. You MUST generate only read-only single-statement queries complying with ${schemaContext.databaseType} and verified schema tables/columns.`;
          continue;
        } else {
          const timingSummary = instrumenter.finalize(false);
          return {
            understanding: parsed.understanding || request.question,
            sql: generatedSql,
            tablesUsed: parsed.tablesUsed || [],
            explanation: parsed.explanation || '',
            analyticalPlan: parsed.analyticalPlan,
            assumptions: parsed.assumptions || [],
            warnings: pipelineResult.errors.length > 0 ? pipelineResult.errors : ['Query validation failed'],
            validationPassed: false,
            dialect: schemaContext.databaseType,
            timingSummary
          };
        }
      }

      instrumenter.startStage('final_response_construction', 'OTHER');
      const effectiveSql = pipelineResult.sql;
      const tablesUsed = pipelineResult.relations.physicalTables.length > 0
        ? pipelineResult.relations.physicalTables
        : (Array.isArray(parsed.tablesUsed) ? parsed.tablesUsed : []);

      // All validations passed
      const responseObj: SqlGenerationResponse = {
        understanding: parsed.understanding || request.question,
        sql: effectiveSql,
        tablesUsed,
        explanation: parsed.explanation || (parsed.analyticalPlan && parsed.analyticalPlan.length > 0 ? parsed.analyticalPlan.join('\n') : 'Generated a read-only query matching your question.'),
        analyticalPlan: parsed.analyticalPlan,
        analyticalIntent,
        assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions : [],
        warnings: Array.isArray(parsed.warnings) ? [...parsed.warnings, ...pipelineResult.warnings] : pipelineResult.warnings,
        validationPassed: true,
        intent: 'DATA_QUERY',
        sourceType: 'CONNECTED_DATABASE',
        wasRepaired: pipelineResult.wasRepaired,
        originalSql: pipelineResult.originalSql,
        repairDetails: pipelineResult.repairDetails,
        dialect: schemaContext.databaseType,
        executionResult,
        resultInsight
      };
      instrumenter.endStage('final_response_construction');
      responseObj.timingSummary = instrumenter.finalize(true);
      return responseObj;
    }

    throw new Error('Could not generate a valid query matching the database schema.');
  } catch (err: any) {
      if (err instanceof AiCancellationError || err?.isCancelled) {
        const timingSummary = instrumenter.finalize(false, err);
        return {
          understanding: request.question,
          sql: '',
          tablesUsed: [],
          explanation: 'The AI operation was cancelled.',
          assumptions: [],
          warnings: ['The AI operation was cancelled.'],
          validationPassed: false,
          isCancelled: true,
          timingSummary
        };
      }
      throw err;
    }
  }

  /**
   * Generates SQL with an optional metadata/explanation enrichment step.
   * If metadata generation times out or is slow, the valid SQL from step 1 is strictly preserved.
   */
  public static async generateSqlWithMetadata(
    request: SqlGenerationRequest,
    metadataStep?: (sql: string) => Promise<{ explanation?: string; assumptions?: string[]; warnings?: string[] }>
  ): Promise<SqlGenerationResponse> {
    const baseResult = await this.generateSql(request);

    // If SQL generation failed or wasn't generated, return base result
    if (!baseResult.validationPassed || !baseResult.sql) {
      return baseResult;
    }

    if (!metadataStep) {
      return baseResult;
    }

    try {
      const isComplex = isComplexAnalyticalQuestion(request.question);
      const timeoutMs = request.timeoutMs || getAiRequestTimeoutMs({ isComplex });

      // Run metadata step with strict timeout
      let timer: NodeJS.Timeout | null = null;
      const metadataResult = await Promise.race([
        metadataStep(baseResult.sql),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new AiTimeoutError(AI_TIMEOUT_USER_MESSAGE)), timeoutMs);
        })
      ]).finally(() => {
        if (timer) clearTimeout(timer);
      });

      return {
        ...baseResult,
        explanation: metadataResult.explanation || baseResult.explanation,
        assumptions: metadataResult.assumptions || baseResult.assumptions,
        warnings: [...baseResult.warnings, ...(metadataResult.warnings || [])]
      };
    } catch (metaErr: any) {
      if (isAiTimeoutError(metaErr)) {
        Logger.warn('Metadata generation timed out; preserving valid SQL', {
          sql: baseResult.sql,
          error: String(metaErr?.message || metaErr)
        });
        return {
          ...baseResult,
          // Preserves valid SQL!
          explanation: AI_TIMEOUT_USER_MESSAGE,
          warnings: [...baseResult.warnings, AI_TIMEOUT_USER_MESSAGE],
          isTimeout: true
        };
      }
      return baseResult;
    }
  }

  public static async generateDataQualityRecommendations(summary: any): Promise<string> {
    if (!AiProviderService.isConfigured()) {
      throw new Error('AI service is not configured.');
    }

    const prompt = `
You are DataPilot AI, an expert Data Quality and Data Engineering analyst.
Analyze the following Data Quality profile summary and provide 3-5 specific, actionable recommendations for data cleanup, schema optimization, or business logic improvements.
Provide your response in clean markdown format, using bullet points. Do not mention that you are an AI or repeat the prompt.

Data Quality Summary:
${JSON.stringify(summary, null, 2)}
`;

    try {
      const response = await generateContentWithFallback({
        contents: prompt
      });

      return response.text || 'No recommendations generated.';
    } catch (error: any) {
      Logger.error('Failed to generate Data Quality recommendations', error);
      throw new Error('AI generation failed.');
    }
  }

  /**
   * Explains SQL query in both simple and technical terms
   */
  public static async explainSql(sql: string, sessionId: string): Promise<ExplainSqlResponse> {
    if (!AiProviderService.isConfigured()) {
      throw new Error('AI service is not configured.');
    }

    const adapter = ConnectionManager.getInstance().getAdapter(sessionId);
    const dialect = adapter?.type || 'the connected database';

    // Safety check first
    const safety = QuerySafetyValidator.validate(sql);
    if (!safety.isValid) {
      throw new Error(`Invalid query: ${safety.error}`);
    }

    const prompt = `
You are DataPilot AI, an expert ${dialect} database analyst.
Analyze the following SQL query and explain it clearly.

SQL QUERY:
\`\`\`sql
${sql}
\`\`\`

Return a JSON object conforming to this exact structure:
{
  "simpleExplanation": "Clear, plain-English explanation for a beginner or business user explaining what business question this answers and what the output shows.",
  "technicalExplanation": "Detailed technical breakdown explaining the query structure, execution mechanics, and optimization aspects for the connected database dialect.",
  "tablesUsed": ["table1", "table2"],
  "joins": ["JOIN type and conditions, or 'None'"],
  "filters": ["WHERE/HAVING conditions applied, or 'None'"],
  "aggregations": ["Aggregations performed (SUM, COUNT, etc.), or 'None'"],
  "sortingAndGrouping": ["GROUP BY and ORDER BY clauses, or 'None'"]
}
`;

    let response: any;
    try {
      response = await generateContentWithFallback({
        contents: prompt,
        config: {
          temperature: 0.2,
          responseMimeType: 'application/json'
        }
      });
    } catch (err: any) {
      if (isAiTimeoutError(err)) {
        return {
          simpleExplanation: AI_TIMEOUT_USER_MESSAGE,
          technicalExplanation: `The SQL query was preserved. (Explanation timed out. Please retry or simplify the question.)`,
          tablesUsed: [],
          joins: [],
          filters: [],
          aggregations: [],
          sortingAndGrouping: []
        };
      }
      throw err;
    }

    const parseResult = AiResponseParser.parseGenericJson(response.text || '{}', {
      simpleExplanation: 'This query extracts data from the database.',
      technicalExplanation: 'Standard read-only query execution for the connected database.',
      tablesUsed: [],
      joins: [],
      filters: [],
      aggregations: [],
      sortingAndGrouping: []
    });
    const parsed: any = parseResult.data || {};
    return {
      simpleExplanation: parsed.simpleExplanation || 'This query extracts data from the database.',
      technicalExplanation: parsed.technicalExplanation || 'Standard read-only query execution for the connected database.',
      tablesUsed: Array.isArray(parsed.tablesUsed) ? parsed.tablesUsed : [],
      joins: Array.isArray(parsed.joins) ? parsed.joins : [],
      filters: Array.isArray(parsed.filters) ? parsed.filters : [],
      aggregations: Array.isArray(parsed.aggregations) ? parsed.aggregations : [],
      sortingAndGrouping: Array.isArray(parsed.sortingAndGrouping) ? parsed.sortingAndGrouping : []
    };
  }

  /**
   * Explains the execution results strictly based on returned data
   */
  public static async explainResults(
    query: string,
    columns: { name: string; type?: string }[],
    rows: any[],
    rowCount: number,
    executionTimeMs: number
  ): Promise<ExplainResultsResponse> {
    if (!AiProviderService.isConfigured()) {
      throw new Error('AI service is not configured.');
    }

    // Cost / Token control: Sample up to 40 rows and summarize
    const sampleRows = rows.slice(0, 40);

    const prompt = `
You are DataPilot AI, a senior data analyst.
Explain the returned query results objectively and accurately.

CRITICAL RULES:
1. Base your explanation and insights ONLY on the real numbers and rows provided below.
2. NEVER invent numbers, metrics, or facts not present in this dataset.
3. Be concise, direct, and actionable.

QUERY:
${query}

METRICS:
- Total Returned Rows: ${rowCount}
- Query Execution Time: ${executionTimeMs}ms
- Columns: ${columns.map(c => `${c.name} (${c.type || 'unknown'})`).join(', ')}

SAMPLE DATA (${sampleRows.length} of ${rowCount} rows):
${JSON.stringify(sampleRows, null, 2)}

Return a JSON object conforming to this exact structure:
{
  "summary": "1-2 sentence high-level overview of what the query returned and the primary conclusion.",
  "keyInsights": [
    "Specific factual insight #1 citing actual numbers from the rows",
    "Specific factual insight #2 citing actual numbers from the rows",
    "Specific factual insight #3 citing actual numbers from the rows"
  ],
  "dataTrends": [
    "Notable patterns or distributions observed in the data"
  ]
}
`;

    let response: any;
    try {
      response = await generateContentWithFallback({
        contents: prompt,
        config: {
          temperature: 0.1,
          responseMimeType: 'application/json'
        }
      });
    } catch (err: any) {
      if (isAiTimeoutError(err)) {
        return {
          summary: AI_TIMEOUT_USER_MESSAGE,
          keyInsights: [],
          dataTrends: [],
          rowCount
        };
      }
      throw err;
    }

    const parseResult = AiResponseParser.parseGenericJson(response.text || '{}', {
      summary: `Returned ${rowCount} rows in ${executionTimeMs}ms.`,
      keyInsights: [],
      dataTrends: []
    });
    const parsed: any = parseResult.data || {};
    return {
      summary: parsed.summary || `Returned ${rowCount} rows in ${executionTimeMs}ms.`,
      keyInsights: Array.isArray(parsed.keyInsights) ? parsed.keyInsights : [],
      dataTrends: Array.isArray(parsed.dataTrends) ? parsed.dataTrends : [],
      rowCount
    };
  }

  /**
   * Deterministic, strictly evidence-based result summary that never invents data
   * and guarantees a graceful fallback if AI insight generation fails or times out.
   */
  public static buildDeterministicResultSummary(
    query: string,
    columns: { name: string; type?: string }[],
    rows: any[],
    rowCount: number,
    executionTimeMs: number
  ): ExplainResultsResponse {
    if (!rows || rows.length === 0 || rowCount === 0) {
      return {
        summary: `Query executed in ${executionTimeMs}ms and returned 0 rows.`,
        keyInsights: ['No matching records were found in the dataset.'],
        dataTrends: [],
        rowCount: 0
      };
    }

    const keyInsights: string[] = [];
    const dataTrends: string[] = [];
    const firstRow = rows[0];

    // Identify numeric metric columns
    const numericCols = columns.filter(c => {
      const val = firstRow[c.name];
      return typeof val === 'number' || (val !== null && val !== '' && !isNaN(Number(val)));
    });

    // Identify primary label or entity column
    const labelCol = columns.find(c => {
      const lower = c.name.toLowerCase();
      return /name|title|product|category|item|entity|id/i.test(lower);
    }) || columns[0];

    if (labelCol && numericCols.length > 0) {
      const topEntity = firstRow[labelCol.name];
      const metricsText = numericCols.slice(0, 3).map(nc => {
        const val = Number(firstRow[nc.name]);
        return `${nc.name}: ${isNaN(val) ? firstRow[nc.name] : val.toLocaleString()}`;
      }).join(', ');
      keyInsights.push(`Leading record: "${topEntity}" with ${metricsText}.`);
    }

    if (rows.length > 1 && numericCols.length > 0) {
      const primaryCol = numericCols[0].name;
      const values = rows.map(r => Number(r[primaryCol])).filter(v => !isNaN(v));
      if (values.length > 0) {
        const max = Math.max(...values);
        const min = Math.min(...values);
        const avg = Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100;
        dataTrends.push(
          `${primaryCol} across ${rows.length} rows ranges from ${min.toLocaleString()} to ${max.toLocaleString()} (average: ${avg.toLocaleString()}).`
        );
      }
    }

    return {
      summary: `Returned ${rowCount} rows in ${executionTimeMs}ms based on executed query results.`,
      keyInsights: keyInsights.length > 0 ? keyInsights : [`Query returned ${rowCount} verified records across ${columns.length} columns.`],
      dataTrends,
      rowCount
    };
  }

  /**
   * Generates grounded result insights with guaranteed graceful fallback
   */
  public static async generateResultInsight(
    query: string,
    columns: { name: string; type?: string }[],
    rows: any[],
    rowCount: number,
    executionTimeMs: number,
    _analyticalPlan?: string[]
  ): Promise<ExplainResultsResponse> {
    try {
      const result = await this.explainResults(query, columns, rows, rowCount, executionTimeMs);
      if (result.summary === AI_TIMEOUT_USER_MESSAGE) {
        const fallback = this.buildDeterministicResultSummary(query, columns, rows, rowCount, executionTimeMs);
        return {
          ...fallback,
          summary: `${AI_TIMEOUT_USER_MESSAGE} ${fallback.summary}`
        };
      }
      return result;
    } catch (err: any) {
      Logger.warn('AI insight generation failed, using evidence-based deterministic fallback', {
        error: String(err?.message || err)
      });
      return this.buildDeterministicResultSummary(query, columns, rows, rowCount, executionTimeMs);
    }
  }

  /**
   * Fixes a failed SQL query using database schema and error message
   */
  public static async fixSqlError(
    failedSql: string,
    errorMessage: string,
    sessionId: string
  ): Promise<FixSqlErrorResponse> {
    const udl = UnifiedDataLayer.getInstance();
    const adapter = ConnectionManager.getInstance().getAdapter(sessionId);
    const isDbConnected = Boolean(adapter && adapter.isConnected());
    const sessionDatasets = udl.getDatasets(sessionId);

    if (!isDbConnected && sessionDatasets.length === 0) {
      throw new Error('Database is not connected and no imported datasets exist.');
    }

    const dialect = isDbConnected ? (adapter?.type || 'PostgreSQL') : 'SQLite';

    let schemaTables: TableSchemaContext[] = [];
    let formattedPromptContext = '';

    if (isDbConnected && adapter) {
      const schemaContext = await SchemaContextService.buildContext(adapter, failedSql);
      schemaTables = schemaContext.tables;
      formattedPromptContext = schemaContext.formattedPromptContext;
    } else {
      const schemaContext = SchemaContextService.buildContextForDatasets(sessionDatasets, failedSql);
      schemaTables = schemaContext.tables;
      formattedPromptContext = schemaContext.formattedPromptContext;
    }

    // 1. Attempt deterministic execution-feedback repair first
    const deterministicRepair = SqlRepairEngine.repairExecutionError(
      failedSql,
      errorMessage,
      dialect,
      schemaTables
    );

    if (deterministicRepair.wasRepaired) {
      const pipelineRes = SqlValidationPipeline.validateAndRepair(
        deterministicRepair.repairedSql,
        dialect,
        schemaTables,
        { autoRepair: false }
      );

      if (pipelineRes.isValid) {
        return {
          originalSql: failedSql,
          errorMessage,
          suggestedSql: deterministicRepair.repairedSql,
          explanation: `Automatically repaired SQL for ${dialect}: ${deterministicRepair.repairDetails || 'corrected compound branch structure'}`,
          tablesUsed: pipelineRes.relations.physicalTables,
          assumptions: [],
          warnings: pipelineRes.warnings,
          validationPassed: true,
          wasRepaired: true,
          repairDetails: deterministicRepair.repairDetails
        };
      }
    }

    // 2. If deterministic repair not applicable, consult AI
    if (!AiProviderService.isConfigured()) {
      throw new Error(`AI service is not configured and deterministic repair could not resolve: ${errorMessage}`);
    }

    const prompt = `
You are DataPilot AI, an expert ${dialect} database analyst.
A user query failed with an execution error. Fix the query using the VERIFIED DATABASE SCHEMA.

${formattedPromptContext}

FAILED SQL:
\`\`\`sql
${failedSql}
\`\`\`

DATABASE ERROR MESSAGE:
"${errorMessage}"

RULES:
1. Fix syntax, missing columns, invalid tables, or incorrect compound query branch ordering.
2. In compound queries (UNION, UNION ALL, INTERSECT, EXCEPT), NEVER place ORDER BY or LIMIT before UNION without subquery or CTE isolation.
3. Use ONLY real tables and columns present in the schema context.
4. The query MUST be read-only (SELECT or WITH).
5. Do not invent columns or tables.

Return a JSON object conforming to this exact structure:
{
  "suggestedSql": "SELECT ...",
  "explanation": "Clear explanation of what was wrong and how the fix corrects it.",
  "tablesUsed": ["table1"],
  "assumptions": [],
  "warnings": []
}
`;

    let response: any;
    try {
      response = await generateContentWithFallback({
        contents: prompt,
        config: {
          temperature: 0.1,
          responseMimeType: 'application/json'
        }
      });
    } catch (err: any) {
      if (isAiTimeoutError(err)) {
        return {
          originalSql: failedSql,
          errorMessage,
          suggestedSql: failedSql,
          explanation: AI_TIMEOUT_USER_MESSAGE,
          tablesUsed: [],
          assumptions: [],
          warnings: [AI_TIMEOUT_USER_MESSAGE],
          validationPassed: false
        };
      }
      throw err;
    }

    const responseText = (response.text || '').trim();
    let rawSuggestedSql = '';
    let parsedExplanation = 'Corrected SQL based on database schema and dialect rules.';
    let parsedTables: string[] = [];
    let parsedAssumptions: string[] = [];
    let parsedWarnings: string[] = [];

    const parseResult = AiResponseParser.parseGenericJson(responseText, {});
    if (parseResult.success && parseResult.data && typeof parseResult.data === 'object') {
      const p: any = parseResult.data;
      rawSuggestedSql = (p.suggestedSql || p.sql || '').trim();
      parsedExplanation = p.explanation || parsedExplanation;
      parsedTables = Array.isArray(p.tablesUsed) ? p.tablesUsed : [];
      parsedAssumptions = Array.isArray(p.assumptions) ? p.assumptions : [];
      parsedWarnings = Array.isArray(p.warnings) ? p.warnings : [];
    } else {
      // Deterministic SQL extraction fallback if surrounding JSON was malformed
      const extracted = AiResponseParser.extractSqlFromText(responseText);
      if (extracted) {
        rawSuggestedSql = extracted;
        parsedWarnings = [AiResponseParser.PRESERVED_SQL_USER_MESSAGE];
      }
    }

    if (!rawSuggestedSql) {
      return {
        originalSql: failedSql,
        errorMessage,
        suggestedSql: failedSql,
        explanation: 'Could not automatically generate a valid fix from AI response. Please refine the query manually.',
        tablesUsed: [],
        assumptions: [],
        warnings: [AiResponseParser.INVALID_FORMAT_USER_MESSAGE],
        validationPassed: false
      };
    }

    // Pass suggested SQL through SqlValidationPipeline with autoRepair enabled
    const pipelineRes = SqlValidationPipeline.validateAndRepair(
      rawSuggestedSql,
      dialect,
      schemaTables,
      { autoRepair: true }
    );

    const warnings = [...parsedWarnings, ...pipelineRes.warnings];
    if (!pipelineRes.isValid && pipelineRes.errors.length > 0) {
      warnings.push(...pipelineRes.errors);
    }

    return {
      originalSql: failedSql,
      errorMessage,
      suggestedSql: pipelineRes.sql,
      explanation: parsedExplanation,
      tablesUsed: pipelineRes.relations.physicalTables.length > 0 ? pipelineRes.relations.physicalTables : parsedTables,
      assumptions: parsedAssumptions,
      warnings,
      validationPassed: pipelineRes.isValid,
      wasRepaired: pipelineRes.wasRepaired,
      repairDetails: pipelineRes.repairDetails
    };
  }

  /**
   * Builds the prompt for natural language to SQL generation
   */
  private static buildSqlGenerationPrompt(
    question: string,
    schemaText: string,
    dialect: string,
    history?: { role: string; content: string; sql?: string }[],
    retryFeedback?: string
  ): string {
    let historyText = '';
    if (history && history.length > 0) {
      historyText = '### RECENT CONVERSATION HISTORY (FOR CONTEXT & FOLLOW-UPS):\n';
      // Take last 5 history items
      for (const item of history.slice(-5)) {
        historyText += `${item.role.toUpperCase()}: ${item.content}\n`;
        if (item.sql) {
          historyText += `GENERATED_SQL: ${item.sql}\n`;
        }
      }
      historyText += '\n';
    }

    let retryText = '';
    if (retryFeedback) {
      retryText = `\n### CORRECTION FEEDBACK FROM PREVIOUS ATTEMPT:\n${retryFeedback}\n`;
    }

    const dialectRules: Record<string, string> = {
      postgresql: 'Use PostgreSQL syntax and LIMIT/OFFSET where appropriate. In compound queries (UNION/INTERSECT/EXCEPT), any branch with ORDER BY must be enclosed in parentheses or subquery.',
      mysql: 'Use MySQL syntax and LIMIT/OFFSET where appropriate. In compound queries (UNION/INTERSECT/EXCEPT), any branch with ORDER BY must be enclosed in parentheses or subquery. Every derived table in FROM must have an alias. Do not use PostgreSQL-only functions.',
      sqlite: 'Use SQLite syntax. CRITICAL: In compound queries (UNION, UNION ALL, INTERSECT, EXCEPT), NEVER place ORDER BY or LIMIT directly before UNION/UNION ALL. If a branch requires TOP 1 or ranking, isolate it inside a subquery (e.g. SELECT * FROM (SELECT ... ORDER BY ... LIMIT 1) AS b1) or a separate CTE. Use strftime() for date formatting.',
      sqlserver: 'Use SQL Server syntax. Use TOP for simple limits, or OFFSET/FETCH only with a deterministic ORDER BY. Never use LIMIT.',
      oracle: 'Use Oracle syntax. Use FETCH FIRST/OFFSET or an Oracle-compatible row limiting pattern; do not use LIMIT.'
    };
    const selectedDialectRules = dialectRules[dialect.toLowerCase()] || `Use syntax supported by ${dialect}.`;

    return `
You are DataPilot AI, an expert ${dialect} Data Analyst and Database Copilot.
Convert the user's natural language question into an accurate, optimized, read-only query for the connected ${dialect} database.

${schemaText}

${historyText}${retryText}
USER QUESTION:
"${question}"

CRITICAL SYSTEM INSTRUCTIONS:
1. STRICT SCHEMA GROUNDING:
   - Use ONLY real tables and columns present in the verified schema above.
   - NEVER invent table names, column names, relationships, or metrics.
   - If the user asks for a metric or concept (e.g. "churn", "growth", "revenue", "profit") and the required columns DO NOT exist in the database, set "sql": "" and state in "warnings": ["I cannot calculate this reliably because the connected database does not contain the required fields."].

2. READ-ONLY ${dialect.toUpperCase()} SQL:
   - Generate ONLY single-statement SELECT or WITH queries.
   - DO NOT generate INSERT, UPDATE, DELETE, DROP, ALTER, TRUNCATE, CREATE, GRANT, REVOKE, CALL, DO, or multi-statement queries.
   - Always qualify column names with table name or table alias when joining multiple tables to avoid ambiguity.
  - Use only syntax and functions supported by ${dialect}. Do not use PostgreSQL-only syntax for another dialect.
  - DIALECT RULE: ${selectedDialectRules}
   - Apply reasonable LIMIT clauses (e.g., LIMIT 100) if user asks for top/bottom or large queries, unless aggregating.

3. AMBIGUITY HANDLING:
   - NEVER generate generic fallback queries (such as SELECT * FROM table LIMIT 100) when the question is vague, conversational, or ambiguous.
   - If the user's question is ambiguous, underspecified, or lacks specific metrics/dimensions, set:
     "clarificationNeeded": true,
     "clarificationQuestion": "What would you like to analyze: revenue, quantity, or number of orders?",
     "clarificationOptions": ["Revenue", "Order Count", "Units Sold"],
     "sql": ""
   - If the intent is sufficiently clear, generate the SQL directly without asking.

4. SEPARATION OF CONCERNS (SQL ONLY):
   - DO NOT generate long speculative explanations, business narratives, or hypothetical reasons in this response.
   - Return only the structured analyticalPlan describing the calculation steps and the optimal read-only SQL.
   - Factual data insights will be generated after query execution based strictly on actual returned rows.

Return a JSON object conforming to this exact structure:
{
  "understanding": "Short description of what the user requested",
  "analyticalPlan": [
    "Step 1: Metric calculation or aggregation",
    "Step 2: Filtering or ordering"
  ],
  "sql": "SELECT ...",
  "tablesUsed": ["schema.table1", "schema.table2"],
  "explanation": "Short summary of the query logic",
  "assumptions": ["Any reasonable assumption made"],
  "warnings": ["Any warnings or caveats"],
  "clarificationNeeded": false,
  "clarificationQuestion": "",
  "clarificationOptions": []
}
`;
  }

  /**
   * Deterministic schema-grounded query fallback for analytical questions when external AI encounters transient limits
   */
  private static buildDeterministicQueryFallback(
    question: string,
    schemaContext: any
  ): SqlGenerationResponse | null {
    const qLower = question.toLowerCase().trim();
    const tables = schemaContext.tables || [];
    const isPostgres = (schemaContext.databaseType || '').toLowerCase().includes('postgr');

    // Pattern 1: Monthly sales
    if (qLower.includes('sales') && qLower.includes('month')) {
      const ordersTbl = tables.find((t: any) => t.tableName.toLowerCase() === 'orders');
      if (ordersTbl) {
        const amountCol = ordersTbl.columns.find((c: any) => /total_amount|amount|sales|total/i.test(c.name))?.name || 'total_amount';
        const dateCol = ordersTbl.columns.find((c: any) => /order_date|date|created_at/i.test(c.name))?.name || 'order_date';
        const tblName = isPostgres ? `"${ordersTbl.schemaName}"."${ordersTbl.tableName}"` : ordersTbl.tableName;
        const sql = isPostgres
          ? `SELECT date_trunc('month', "${dateCol}") AS month, SUM("${amountCol}") AS total_sales FROM ${tblName} GROUP BY 1 ORDER BY 1;`
          : `SELECT strftime('%Y-%m', ${dateCol}) AS month, SUM(${amountCol}) AS total_sales FROM ${tblName} GROUP BY 1 ORDER BY 1;`;
        return {
          understanding: 'Total sales aggregated by month',
          sql,
          tablesUsed: [ordersTbl.fullTableName || `${ordersTbl.schemaName}.${ordersTbl.tableName}`],
          explanation: `Calculated monthly total sales from ${ordersTbl.tableName} using ${schemaContext.databaseType} date truncation and SUM aggregation.`,
          assumptions: [],
          warnings: [],
          validationPassed: true
        };
      }
    }

    // Pattern 2: Top customers by revenue
    if (qLower.includes('top') && qLower.includes('customer') && (qLower.includes('revenue') || qLower.includes('sales'))) {
      const customersTbl = tables.find((t: any) => t.tableName.toLowerCase() === 'customers');
      const ordersTbl = tables.find((t: any) => t.tableName.toLowerCase() === 'orders');
      if (customersTbl && ordersTbl) {
        const custName = isPostgres ? `"${customersTbl.schemaName}"."${customersTbl.tableName}"` : customersTbl.tableName;
        const ordName = isPostgres ? `"${ordersTbl.schemaName}"."${ordersTbl.tableName}"` : ordersTbl.tableName;
        const sql = isPostgres
          ? `SELECT c.customer_id, c.first_name, c.last_name, SUM(o.total_amount) AS revenue FROM ${custName} c JOIN ${ordName} o ON c.customer_id = o.customer_id GROUP BY c.customer_id, c.first_name, c.last_name ORDER BY revenue DESC LIMIT 10;`
          : `SELECT c.customer_id, c.first_name, c.last_name, SUM(o.total_amount) AS revenue FROM ${custName} c JOIN ${ordName} o ON c.customer_id = o.customer_id GROUP BY c.customer_id, c.first_name, c.last_name ORDER BY revenue DESC LIMIT 10;`;
        return {
          understanding: 'Top 10 customers ranked by total revenue',
          sql,
          tablesUsed: [customersTbl.fullTableName || customersTbl.tableName, ordersTbl.fullTableName || ordersTbl.tableName],
          explanation: `Joined ${customersTbl.tableName} and ${ordersTbl.tableName} on customer_id to calculate total revenue per customer.`,
          assumptions: [],
          warnings: [],
          validationPassed: true
        };
      }
    }

    // Pattern 3: Count customers
    if (qLower.includes('how many') && qLower.includes('customer')) {
      const customersTbl = tables.find((t: any) => t.tableName.toLowerCase() === 'customers');
      if (customersTbl) {
        const custName = isPostgres ? `"${customersTbl.schemaName}"."${customersTbl.tableName}"` : customersTbl.tableName;
        return {
          understanding: 'Total count of customers in database',
          sql: `SELECT COUNT(*) AS total_customers FROM ${custName};`,
          tablesUsed: [customersTbl.fullTableName || customersTbl.tableName],
          explanation: `Counts all records in ${customersTbl.tableName}.`,
          assumptions: [],
          warnings: [],
          validationPassed: true
        };
      }
    }

    // Pattern 4: General count or select on single table / dataset
    if (tables.length === 1 && (qLower.includes('how many') || qLower.includes('count') || qLower.includes('total'))) {
      const tbl = tables[0];
      const tblName = isPostgres && tbl.schemaName ? `"${tbl.schemaName}"."${tbl.tableName}"` : `"${tbl.tableName}"`;
      return {
        understanding: `Count records in ${tbl.tableName}`,
        sql: `SELECT COUNT(*) AS total_count FROM ${tblName};`,
        tablesUsed: [tbl.fullTableName || tbl.tableName],
        explanation: `Counts records in ${tbl.tableName}.`,
        assumptions: [],
        warnings: [],
        validationPassed: true
      };
    }

    return null;
  }

  /**
   * Generates a complete, multi-widget Dashboard proposal grounded strictly in verified database schema
   */
  public static async generateDashboardPlan(
    prompt: string,
    sessionId: string
  ): Promise<{
    dashboardTitle: string;
    dashboardDescription: string;
    widgets: {
      title: string;
      description: string;
      chartType: 'kpi' | 'bar' | 'horizontal_bar' | 'line' | 'area' | 'pie' | 'donut' | 'scatter' | 'histogram' | 'table';
      colSpan: 3 | 4 | 6 | 8 | 12;
      height: number;
      sql: string;
      sourceTable?: string;
      explanation: string;
    }[];
    warnings: string[];
  }> {
    const adapter = ConnectionManager.getInstance().getAdapter(sessionId);
    if (!adapter || !adapter.isConnected()) {
      throw new Error('Database is not connected. Please connect to a database first to generate dashboards.');
    }
    const schemaContext = await SchemaContextService.buildContext(adapter, prompt);
    const schemaText = schemaContext.formattedPromptContext;

    // If Gemini is not configured, generate a deterministic dashboard using the actual discovered schema
    if (!isGeminiConfigured() || schemaContext.tables.length === 0) {
      return this.generateDeterministicDashboardPlan(prompt, schemaContext);
    }

    const systemPrompt = `
You are DataPilot AI, an elite Data Architect and Executive Dashboard Designer.
The user wants to generate a complete analytics dashboard in DataPilot based on their natural language request:
"${prompt}"

${schemaText}

CRITICAL RULES:
1. STRICT SCHEMA GROUNDING:
   - Use ONLY actual tables and columns present in the schema above.
   - Do NOT invent any tables, columns, or metrics.
   - Generate between 3 and 6 cohesive widgets that together answer the user's dashboard objective.
2. READ-ONLY SQL:
   - Every single widget SQL statement must be a safe, read-only SELECT query.
   - Limit raw row queries to 50 rows, aggregations/group by to 10-20 rows.
3. APPROPRIATE CHART TYPES:
   - KPI for single metrics/totals (colSpan: 3 or 4, height: 180)
   - Line / Area for temporal trends over dates (colSpan: 6 or 8, height: 320)
   - Bar / Horizontal Bar for categorical breakdowns (colSpan: 6, height: 320)
   - Pie / Donut for status or category shares with <= 8 categories (colSpan: 4 or 6, height: 320)
   - Table for multi-column record lists (colSpan: 12, height: 360)

Return JSON adhering to this exact format:
{
  "dashboardTitle": "Clear, Professional Dashboard Title",
  "dashboardDescription": "Executive description of metrics and insights tracked",
  "widgets": [
    {
      "title": "Widget Title",
      "description": "Short explanation",
      "chartType": "kpi",
      "colSpan": 3,
      "height": 180,
      "sql": "SELECT ...",
      "sourceTable": "table_name",
      "explanation": "Why this query was chosen"
    }
  ],
  "warnings": []
}
`;

    try {
      const response = await generateContentWithFallback({
        contents: systemPrompt,
        config: {
          temperature: 0.2,
          responseMimeType: 'application/json'
        }
      });
      const responseText = response.text || '';
      const parseResult = AiResponseParser.parseGenericJson(responseText, null);
      if (!parseResult.success || !parseResult.data) {
        return this.generateDeterministicDashboardPlan(prompt, schemaContext);
      }
      const parsed = parseResult.data;
      const validWidgets = [];

      for (const w of parsed.widgets || []) {
        if (!w.sql || typeof w.sql !== 'string') continue;
        const safety = QuerySafetyValidator.validate(w.sql);
        if (!safety.isValid) continue;

        const schemaVal = SchemaValidator.validate(w.sql, schemaContext.tables);
        if (!schemaVal.isValid) continue;

        validWidgets.push({
          title: w.title || 'Untitled Widget',
          description: w.description || '',
          chartType: w.chartType || 'bar',
          colSpan: ([3, 4, 6, 8, 12].includes(w.colSpan) ? w.colSpan : 6) as 3 | 4 | 6 | 8 | 12,
          height: typeof w.height === 'number' ? w.height : 300,
          sql: w.sql.trim(),
          sourceTable: w.sourceTable || (schemaContext.tables[0]?.tableName ?? undefined),
          explanation: w.explanation || ''
        });
      }

      if (validWidgets.length === 0) {
        return this.generateDeterministicDashboardPlan(prompt, schemaContext);
      }

      return {
        dashboardTitle: parsed.dashboardTitle || 'Custom Analytics Dashboard',
        dashboardDescription: parsed.dashboardDescription || `Dashboard generated for: ${prompt}`,
        widgets: validWidgets,
        warnings: parsed.warnings || []
      };
    } catch {
      return this.generateDeterministicDashboardPlan(prompt, schemaContext);
    }
  }

  /**
   * Deterministic schema-grounded fallback for dashboard creation
   */
  private static generateDeterministicDashboardPlan(
    prompt: string,
    schemaContext: any
  ): {
    dashboardTitle: string;
    dashboardDescription: string;
    widgets: any[];
    warnings: string[];
  } {
    const tables = schemaContext.tables || [];
    if (tables.length === 0) {
      return {
        dashboardTitle: 'Analytics Dashboard',
        dashboardDescription: 'Please connect a database to discover available tables and metrics.',
        widgets: [],
        warnings: ['No database tables available in the current connection.']
      };
    }

    const widgets = [];
    const mainTable = tables[0];
    const tableName = mainTable.name;
    const safeTable = `"${mainTable.schema}"."${tableName}"`;

    // 1. KPI: Total row count
    widgets.push({
      title: `Total ${tableName} Records`,
      description: `Overall count of entries in ${tableName}`,
      chartType: 'kpi',
      colSpan: 4,
      height: 180,
      sql: `SELECT COUNT(*) AS total_count FROM ${safeTable};`,
      sourceTable: tableName,
      explanation: 'Provides immediate benchmark metric for the dataset size.'
    });

    // 2. Categorical breakdown if a text column exists
    const textCols = mainTable.columns.filter((c: any) =>
      ['varchar', 'text', 'character varying', 'char'].includes(c.dataType.toLowerCase())
    );
    if (textCols.length > 0) {
      const col = textCols[0].name;
      widgets.push({
        title: `Distribution by ${col}`,
        description: `Breakdown of records grouped by ${col}`,
        chartType: 'bar',
        colSpan: 8,
        height: 320,
        sql: `SELECT "${col}", COUNT(*) AS count FROM ${safeTable} GROUP BY "${col}" ORDER BY count DESC LIMIT 10;`,
        sourceTable: tableName,
        explanation: 'Shows concentration of top categories.'
      });
    }

    // 3. Numeric measure if numeric column exists
    const numCols = mainTable.columns.filter((c: any) =>
      ['int', 'integer', 'numeric', 'decimal', 'double precision', 'real', 'bigint'].includes(c.dataType.toLowerCase())
    );
    if (numCols.length > 0) {
      const numCol = numCols[0].name;
      widgets.push({
        title: `Total & Average ${numCol}`,
        description: `Key aggregate statistics for ${numCol}`,
        chartType: 'kpi',
        colSpan: 4,
        height: 180,
        sql: `SELECT SUM("${numCol}") AS total, AVG("${numCol}") AS average FROM ${safeTable};`,
        sourceTable: tableName,
        explanation: 'Monitors total volume and central tendency.'
      });
    }

    // 4. Sample Record List
    widgets.push({
      title: `Recent ${tableName} Entries`,
      description: `Preview of raw tabular data from ${tableName}`,
      chartType: 'table',
      colSpan: numCols.length > 0 ? 8 : 12,
      height: 320,
      sql: `SELECT * FROM ${safeTable} LIMIT 25;`,
      sourceTable: tableName,
      explanation: 'Inspect individual records directly on the dashboard canvas.'
    });

    return {
      dashboardTitle: `${tableName.charAt(0).toUpperCase() + tableName.slice(1)} Dashboard`,
      dashboardDescription: `Automated schema-grounded dashboard generated for ${prompt || tableName}`,
      widgets,
      warnings: []
    };
  }

  /**
   * Generates cross-widget factual insights derived strictly from displayed results
   */
  public static async generateDashboardInsights(
    dashboardName: string,
    widgetSummaries: {
      title: string;
      chartType: string;
      rowCount: number;
      columns: string[];
      sampleMetrics: Record<string, any>;
    }[]
  ): Promise<{
    insights: {
      id: string;
      title: string;
      text: string;
      type: 'trend' | 'outlier' | 'benchmark' | 'metric';
      widgetSourceTitle?: string;
      evidence?: string;
    }[];
  }> {
    if (!isGeminiConfigured()) {
      return {
        insights: widgetSummaries.map((w, i) => ({
          id: `ins-${i}`,
          title: `${w.title} Summary`,
          text: `Visualizing ${w.rowCount.toLocaleString()} records across ${w.columns.join(', ')}.`,
          type: 'metric',
          widgetSourceTitle: w.title,
          evidence: `Dataset contains ${w.rowCount} observations.`
        }))
      };
    }

    const prompt = `
You are DataPilot AI, providing executive-level factual insights for the dashboard: "${dashboardName}".

WIDGET DATA SUMMARIES:
${JSON.stringify(widgetSummaries, null, 2)}

STRICT RULES:
1. ONLY state facts directly proven by the numbers provided in the summaries.
2. NEVER invent numbers, never hallucinate percentages, never assume causal explanations.
3. Identify top/bottom values, volumes, concentrations, and key comparisons.

Return JSON:
{
  "insights": [
    {
      "id": "ins-1",
      "title": "Short punchy insight title",
      "text": "Factual description grounded strictly in the data",
      "type": "metric",
      "widgetSourceTitle": "Widget Title",
      "evidence": "Exact metric value from data"
    }
  ]
}
`;

    try {
      const resp = await generateContentWithFallback({
        contents: prompt,
        config: {
          temperature: 0.2,
          responseMimeType: 'application/json'
        }
      });
      const respText = resp.text || '';
      const match = respText.match(/\{[\s\S]*\}/);
      if (match) {
        return JSON.parse(match[0]);
      }
    } catch {
      // Fallback
    }

    return {
      insights: widgetSummaries.map((w, i) => ({
        id: `ins-${i}`,
        title: `${w.title} Overview`,
        text: `Active widget with ${w.rowCount} records returned across ${w.columns.length} columns.`,
        type: 'benchmark',
        widgetSourceTitle: w.title,
        evidence: `Sample metrics: ${JSON.stringify(w.sampleMetrics)}`
      }))
    };
  }
}

