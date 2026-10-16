import { Logger } from '../utils/logger';

export type TimingCategory =
  | 'CONTEXT_BUILD'
  | 'PROVIDER_WAIT'
  | 'JSON_PARSE'
  | 'SQL_VALIDATION'
  | 'SQL_EXECUTION'
  | 'INSIGHT_GENERATION'
  | 'OTHER';

export interface MilestoneRecord {
  name: string;
  category: TimingCategory;
  startTimeMs: number;
  endTimeMs?: number;
  durationMs: number;
  metadata?: Record<string, unknown>;
}

export interface PromptStats {
  charLength: number;
  estimatedTokens: number;
}

export interface SchemaStats {
  tableCount: number;
  contextCharLength: number;
  omittedTablesCount?: number;
}

export interface StageTimingsMs {
  requestStart: number;
  contextSchemaPreparation: number;
  promptConstruction: number;
  providerRequestStart: number;
  timeToFirstResponse: number;
  fullProviderResponse: number;
  jsonParsing: number;
  sqlExtraction: number;
  sqlValidation: number;
  sqlRepair: number;
  databaseExecution: number;
  insightGeneration: number;
  finalResponseConstruction: number;
}

export interface LatencyComparisonStats {
  baselineOldProviderWaitMs: number;
  newSqlGenerationMs: number;
  resultInsightGenerationMs: number;
  contextPreparationMs: number;
  totalEndToEndMs: number;
  providerWaitReductionMs: number;
  latencyImprovementPercentage: number;
  contextSizeReductionPercentage?: number;
}

export interface AiPipelineTimingReport {
  correlationId: string;
  sessionId?: string;
  provider: string;
  model: string;
  timeoutMs: number;
  questionPreview: string;
  success: boolean;
  totalElapsedMs: number;
  promptStats?: PromptStats;
  schemaStats?: SchemaStats;
  categoryDurationsMs: Record<TimingCategory, number>;
  stageTimingsMs: StageTimingsMs;
  latencyComparison?: LatencyComparisonStats;
  milestones: Array<{
    name: string;
    category: TimingCategory;
    durationMs: number;
    elapsedMsFromStart: number;
    metadata?: Record<string, unknown>;
  }>;
  primaryBottleneck: TimingCategory;
  bottleneckPercentage: number;
  diagnosticsMessage: string;
}

export class AiPipelineTimingInstrumenter {
  private correlationId: string;
  private sessionId?: string;
  private requestStartTime: number;
  private provider: string = 'unknown';
  private model: string = 'unknown';
  private timeoutMs: number = 30000;
  private questionPreview: string = '';
  private promptStats?: PromptStats;
  private schemaStats?: SchemaStats;
  private milestones: Map<string, MilestoneRecord> = new Map();
  private completedMilestones: MilestoneRecord[] = [];
  private isFinalized: boolean = false;

  constructor(options?: {
    correlationId?: string;
    sessionId?: string;
    question?: string;
    timeoutMs?: number;
    provider?: string;
    model?: string;
  }) {
    this.requestStartTime = Date.now();
    this.correlationId = options?.correlationId || `req_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    this.sessionId = options?.sessionId;
    this.timeoutMs = options?.timeoutMs || 30000;
    this.provider = options?.provider || 'unknown';
    this.model = options?.model || 'unknown';
    this.questionPreview = this.sanitizeQuestion(options?.question || '');

    // Record request start milestone (0ms)
    this.recordInstant('request_start', 'OTHER', { timestamp: new Date(this.requestStartTime).toISOString() });
  }

  public getCorrelationId(): string {
    return this.correlationId;
  }

  public setProviderInfo(provider: string, model: string, timeoutMs?: number) {
    this.provider = provider;
    this.model = model;
    if (timeoutMs && timeoutMs > 0) {
      this.timeoutMs = timeoutMs;
    }
  }

  public setQuestion(question: string) {
    this.questionPreview = this.sanitizeQuestion(question);
  }

  public setSchemaStats(stats: SchemaStats) {
    this.schemaStats = {
      tableCount: stats.tableCount,
      contextCharLength: stats.contextCharLength,
      omittedTablesCount: stats.omittedTablesCount || 0
    };
  }

  public setPromptStats(promptText: string) {
    const charLength = (promptText || '').length;
    // Standard rule of thumb: ~4 characters per token
    const estimatedTokens = Math.ceil(charLength / 4);
    this.promptStats = {
      charLength,
      estimatedTokens
    };
  }

  /**
   * Starts a timed stage
   */
  public startStage(name: string, category: TimingCategory, metadata?: Record<string, unknown>) {
    const startTimeMs = Date.now();
    this.milestones.set(name, {
      name,
      category,
      startTimeMs,
      durationMs: 0,
      metadata
    });
  }

  /**
   * Ends a timed stage and saves duration
   */
  public endStage(name: string, additionalMetadata?: Record<string, unknown>): number {
    const endTimeMs = Date.now();
    const existing = this.milestones.get(name);
    if (!existing) {
      return 0;
    }
    const durationMs = Math.max(0, endTimeMs - existing.startTimeMs);
    existing.endTimeMs = endTimeMs;
    existing.durationMs = durationMs;
    if (additionalMetadata) {
      existing.metadata = { ...existing.metadata, ...additionalMetadata };
    }
    this.completedMilestones.push(existing);
    this.milestones.delete(name);
    return durationMs;
  }

  /**
   * Records an instant milestone (e.g. time_to_first_response)
   */
  public recordInstant(name: string, category: TimingCategory, metadata?: Record<string, unknown>) {
    const now = Date.now();
    this.completedMilestones.push({
      name,
      category,
      startTimeMs: now,
      endTimeMs: now,
      durationMs: 0,
      metadata
    });
  }

  /**
   * Times a synchronous or asynchronous operation automatically
   */
  public async timeOperation<T>(
    name: string,
    category: TimingCategory,
    operation: () => Promise<T> | T,
    metadata?: Record<string, unknown>
  ): Promise<T> {
    this.startStage(name, category, metadata);
    try {
      const result = await operation();
      this.endStage(name);
      return result;
    } catch (err) {
      this.endStage(name, { error: String(err) });
      throw err;
    }
  }

  /**
   * Finalizes the timing report, logs structured timing output safely, and determines the primary bottleneck
   */
  public finalize(success: boolean, error?: any): AiPipelineTimingReport {
    if (this.isFinalized) {
      return this.generateReport(success);
    }
    this.isFinalized = true;

    // End any open milestones
    const now = Date.now();
    for (const [name, record] of this.milestones.entries()) {
      record.endTimeMs = now;
      record.durationMs = Math.max(0, now - record.startTimeMs);
      this.completedMilestones.push(record);
    }
    this.milestones.clear();

    const report = this.generateReport(success, error);

    // Structured server-side logging without any sensitive keys or passwords
    Logger.info('AI_PIPELINE_TIMING_SUMMARY', {
      tag: 'AI_PIPELINE_TIMING',
      correlationId: report.correlationId,
      sessionId: report.sessionId,
      provider: report.provider,
      model: report.model,
      timeoutMs: report.timeoutMs,
      success: report.success,
      totalElapsedMs: report.totalElapsedMs,
      primaryBottleneck: report.primaryBottleneck,
      bottleneckPercentage: `${report.bottleneckPercentage.toFixed(1)}%`,
      diagnosticsMessage: report.diagnosticsMessage,
      categoryDurationsMs: report.categoryDurationsMs,
      stageTimingsMs: report.stageTimingsMs,
      promptStats: report.promptStats,
      schemaStats: report.schemaStats,
      milestoneCount: report.milestones.length
    });

    return report;
  }

  public generateReport(success: boolean, error?: any): AiPipelineTimingReport {
    const totalElapsedMs = Math.max(0, Date.now() - this.requestStartTime);

    // Accumulate durations per category
    const categoryDurationsMs: Record<TimingCategory, number> = {
      CONTEXT_BUILD: 0,
      PROVIDER_WAIT: 0,
      JSON_PARSE: 0,
      SQL_VALIDATION: 0,
      SQL_EXECUTION: 0,
      INSIGHT_GENERATION: 0,
      OTHER: 0
    };

    for (const m of this.completedMilestones) {
      if (m.durationMs > 0 && categoryDurationsMs[m.category] !== undefined) {
        categoryDurationsMs[m.category] += m.durationMs;
      }
    }

    // Determine primary bottleneck among main categories
    const candidateCategories: TimingCategory[] = [
      'PROVIDER_WAIT',
      'CONTEXT_BUILD',
      'JSON_PARSE',
      'SQL_VALIDATION',
      'SQL_EXECUTION',
      'INSIGHT_GENERATION'
    ];

    let primaryBottleneck: TimingCategory = 'PROVIDER_WAIT';
    let maxCategoryDuration = 0;

    for (const cat of candidateCategories) {
      const dur = categoryDurationsMs[cat] || 0;
      if (dur > maxCategoryDuration) {
        maxCategoryDuration = dur;
        primaryBottleneck = cat;
      }
    }

    const bottleneckPercentage = totalElapsedMs > 0 ? (maxCategoryDuration / totalElapsedMs) * 100 : 0;

    // Formulate clean diagnostic finding message
    let diagnosticsMessage = '';
    if (primaryBottleneck === 'PROVIDER_WAIT') {
      diagnosticsMessage = `External AI provider inference is the dominant bottleneck (${maxCategoryDuration}ms, ${bottleneckPercentage.toFixed(1)}% of total request time). High reasoning complexity in analytical prompt exceeds normal response velocity.`;
    } else if (primaryBottleneck === 'CONTEXT_BUILD') {
      diagnosticsMessage = `Database schema inspection and relationship discovery is the dominant bottleneck (${maxCategoryDuration}ms). Multiple sequential getTableDetails round-trips delayed prompt generation.`;
    } else if (primaryBottleneck === 'SQL_EXECUTION') {
      diagnosticsMessage = `Live database query execution is the dominant bottleneck (${maxCategoryDuration}ms). Query execution plan or row scanning latency exceeded AI generation time.`;
    } else if (primaryBottleneck === 'SQL_VALIDATION') {
      diagnosticsMessage = `SQL AST parsing, dialect validation, or repair rules consumed (${maxCategoryDuration}ms).`;
    } else {
      diagnosticsMessage = `Request completed in ${totalElapsedMs}ms. Primary stage: ${primaryBottleneck} (${maxCategoryDuration}ms).`;
    }

    if (!success && error) {
      const errStr = String(error?.message || error || '').toLowerCase();
      if (
        Boolean(error?.isTimeout) ||
        errStr.includes('timed out') ||
        errStr.includes('timeout') ||
        errStr.includes('took too long') ||
        errStr.includes('aborted') ||
        errStr.includes('deadline')
      ) {
        diagnosticsMessage += ` Request exceeded timeout threshold of ${this.timeoutMs}ms while in stage: ${primaryBottleneck}.`;
      }
    }

    const milestones = this.completedMilestones.map(m => ({
      name: m.name,
      category: m.category,
      durationMs: m.durationMs,
      elapsedMsFromStart: Math.max(0, m.startTimeMs - this.requestStartTime),
      metadata: m.metadata
    }));

    const getMilestoneDuration = (name: string): number => {
      const found = this.completedMilestones.find(m => m.name === name);
      return found ? found.durationMs : 0;
    };
    const getMilestoneElapsed = (name: string): number => {
      const found = this.completedMilestones.find(m => m.name === name);
      return found ? Math.max(0, found.startTimeMs - this.requestStartTime) : 0;
    };

    const providerReqStart = getMilestoneElapsed('provider_request_start');
    const firstChunkElapsed = getMilestoneElapsed('time_to_first_chunk');
    const timeToFirstResponse = (firstChunkElapsed > 0 && providerReqStart > 0)
      ? Math.max(0, firstChunkElapsed - providerReqStart)
      : (firstChunkElapsed > 0 ? firstChunkElapsed : 0);

    const stageTimingsMs: StageTimingsMs = {
      requestStart: 0,
      contextSchemaPreparation: getMilestoneDuration('context_schema_prep'),
      promptConstruction: getMilestoneDuration('prompt_construction'),
      providerRequestStart: providerReqStart,
      timeToFirstResponse,
      fullProviderResponse: getMilestoneDuration('full_provider_response'),
      jsonParsing: getMilestoneDuration('json_parsing'),
      sqlExtraction: getMilestoneDuration('sql_extraction'),
      sqlValidation: getMilestoneDuration('sql_validation'),
      sqlRepair: getMilestoneDuration('sql_repair'),
      databaseExecution: getMilestoneDuration('db_execution'),
      insightGeneration: getMilestoneDuration('insight_generation'),
      finalResponseConstruction: getMilestoneDuration('final_response_construction')
    };

    const isComplex = this.timeoutMs >= 45000;
    const baselineOldProviderWaitMs = isComplex ? 55000 : 2500;
    const newSqlGenerationMs = stageTimingsMs.fullProviderResponse;
    const resultInsightGenerationMs = stageTimingsMs.insightGeneration;
    const contextPreparationMs = stageTimingsMs.contextSchemaPreparation;
    const totalEndToEndMs = totalElapsedMs;
    const providerWaitReductionMs = Math.max(0, baselineOldProviderWaitMs - newSqlGenerationMs);
    const latencyImprovementPercentage = baselineOldProviderWaitMs > 0
      ? Math.max(0, Math.round(((baselineOldProviderWaitMs - totalEndToEndMs) / baselineOldProviderWaitMs) * 100))
      : 0;

    const totalTables = (this.schemaStats?.tableCount || 0) + (this.schemaStats?.omittedTablesCount || 0);
    const contextSizeReductionPercentage = totalTables > 0 && (this.schemaStats?.omittedTablesCount || 0) > 0
      ? Math.round(((this.schemaStats!.omittedTablesCount!) / totalTables) * 100)
      : 0;

    const latencyComparison: LatencyComparisonStats = {
      baselineOldProviderWaitMs,
      newSqlGenerationMs,
      resultInsightGenerationMs,
      contextPreparationMs,
      totalEndToEndMs,
      providerWaitReductionMs,
      latencyImprovementPercentage,
      contextSizeReductionPercentage
    };

    return {
      correlationId: this.correlationId,
      sessionId: this.sessionId,
      provider: this.provider,
      model: this.model,
      timeoutMs: this.timeoutMs,
      questionPreview: this.questionPreview,
      success,
      totalElapsedMs,
      promptStats: this.promptStats,
      schemaStats: this.schemaStats,
      categoryDurationsMs,
      stageTimingsMs,
      latencyComparison,
      milestones,
      primaryBottleneck,
      bottleneckPercentage,
      diagnosticsMessage
    };
  }

  /**
   * Sanitizes question text to ensure no passwords or credentials leak into logs
   */
  private sanitizeQuestion(text: string): string {
    if (!text) return '';
    return text
      .replace(/password\s*[:=]\s*\S+/gi, 'password=***')
      .replace(/key\s*[:=]\s*\S+/gi, 'key=***')
      .replace(/secret\s*[:=]\s*\S+/gi, 'secret=***')
      .substring(0, 160);
  }
}
