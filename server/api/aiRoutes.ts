import { Router, Request, Response } from 'express';
import { AiAssistantService, AiCancellationRegistry } from '../ai/AiAssistantService';
import { AiProviderService } from '../ai/AiProviderService';
import { getSessionId } from './connectionRoutes';
import { ApiResponse } from '../utils/apiResponse';
import { Logger } from '../utils/logger';
import { AuditLogger } from '../utils/auditLogger';
import { isAiTimeoutError, AI_TIMEOUT_USER_MESSAGE } from '../ai/AiTimeoutService';

export const aiRoutes = Router();

/**
 * GET /api/database/ai/status
 * Returns active AI provider configuration and available providers
 */
aiRoutes.get('/ai/status', (_req: Request, res: Response) => {
  const config = AiProviderService.getSanitizedConfig();
  res.json({
    success: true,
    configured: config.isConfigured,
    model: config.model,
    providerId: config.providerId,
    providerName: config.providerName,
    config,
    providers: AiProviderService.listProviders()
  });
});

/**
 * GET /api/database/ai/models
 * Lists available models for a specified AI provider
 */
aiRoutes.get('/ai/models', async (req: Request, res: Response) => {
  try {
    const providerId = (req.query.providerId as string) || undefined;
    const baseUrl = (req.query.baseUrl as string) || undefined;
    const models = await AiProviderService.listModels({ providerId, baseUrl });
    res.json({
      success: true,
      models
    });
  } catch (err: any) {
    res.json({
      success: true,
      models: []
    });
  }
});

/**
 * POST /api/database/ai/test-provider
 * Tests connection to an AI provider without saving configuration
 */
aiRoutes.post('/ai/test-provider', async (req: Request, res: Response) => {
  try {
    const { providerId, model, apiKey, baseUrl } = req.body;
    if (!providerId) {
      ApiResponse.error(res, 400, 'INVALID_INPUT', 'providerId is required.');
      return;
    }

    const testResult = await AiProviderService.testConnection({
      providerId,
      model,
      apiKey,
      baseUrl
    });

    res.json({
      success: testResult.success,
      latencyMs: testResult.latencyMs,
      error: testResult.error
    });
  } catch (err: any) {
    res.json({
      success: false,
      error: err?.message || 'Failed to test provider connection'
    });
  }
});

/**
 * POST /api/database/ai/save-provider
 * Saves and activates an AI provider configuration (API key encrypted server-side)
 */
aiRoutes.post(['/ai/save-provider', '/save-provider'], async (req: Request, res: Response) => {
  try {
    const { providerId, model, apiKey, baseUrl } = req.body;

    if (!providerId || !model || typeof providerId !== 'string' || typeof model !== 'string') {
      ApiResponse.error(res, 400, 'INVALID_INPUT', 'providerId and model are required.');
      return;
    }

    const updatedConfig = AiProviderService.saveConfig({
      providerId: providerId as any,
      model: model.trim(),
      apiKey: apiKey !== undefined ? String(apiKey) : undefined,
      baseUrl: baseUrl !== undefined ? String(baseUrl) : undefined
    });

    res.json({
      success: true,
      config: updatedConfig
    });
  } catch (err: any) {
    ApiResponse.error(res, 500, 'SAVE_FAILED', err?.message || 'Failed to save AI provider configuration');
  }
});

/**
 * POST /api/database/ai/generate-sql
 * Translates natural language into verified read-only PostgreSQL SQL
 */
aiRoutes.post('/ai/generate-sql', async (req: Request, res: Response) => {
  const startTime = Date.now();
  const sessionId = getSessionId(req, res);

  try {
    const { question, selectedTable, conversationHistory, datasetId, sourceType } = req.body;

    if (!question || typeof question !== 'string' || !question.trim()) {
      ApiResponse.error(res, 400, 'INVALID_INPUT', 'Question is required.');
      return;
    }

    if (question.length > 5000) {
      ApiResponse.error(res, 400, 'PROMPT_TOO_LONG', 'Question exceeds 5,000 characters.');
      return;
    }

    const correlationId = (req.headers['x-correlation-id'] || req.headers['x-request-id'] || `req_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`) as string;
    res.setHeader('X-Correlation-Id', correlationId);

    const token = AiCancellationRegistry.register(correlationId);
    let result;
    try {
      result = await AiAssistantService.generateSql({
        question: question.trim(),
        sessionId,
        selectedTable,
        conversationHistory,
        datasetId,
        sourceType,
        correlationId,
        executeImmediately: Boolean(req.body.executeImmediately),
        cancellationToken: token
      });
    } finally {
      AiCancellationRegistry.unregister(correlationId);
    }

    const durationMs = Date.now() - startTime;

    if (result.validationPassed && result.sql) {
      AuditLogger.record({
        type: 'AI_SQL_GENERATED',
        sessionId,
        status: 'success',
        durationMs,
        details: { tablesUsed: result.tablesUsed }
      });
      Logger.info('AI generated SQL query successfully', {
        sessionId,
        tablesUsed: result.tablesUsed,
        durationMs
      });
    } else if (result.intent === 'CONVERSATIONAL' || result.intent === 'HELP') {
      AuditLogger.record({
        type: 'AI_CONVERSATION',
        sessionId,
        status: 'success',
        durationMs,
        details: { intent: result.intent }
      });
    } else if (result.clarificationNeeded) {
      AuditLogger.record({
        type: 'AI_CLARIFICATION_REQUESTED',
        sessionId,
        status: 'success',
        durationMs,
        details: { question: result.clarificationQuestion }
      });
    } else if (result.validationPassed && !result.sql && (result.explanation || result.understanding)) {
      AuditLogger.record({
        type: 'AI_DATASET_ANALYSIS',
        sessionId,
        status: 'success',
        durationMs,
        details: { tablesUsed: result.tablesUsed }
      });
      Logger.info('AI analyzed dataset successfully', {
        sessionId,
        tablesUsed: result.tablesUsed,
        durationMs
      });
    } else {
      AuditLogger.record({
        type: 'AI_SQL_REJECTED',
        sessionId,
        status: 'failure',
        durationMs,
        details: { warnings: result.warnings }
      });
    }

    res.json({
      success: true,
      data: result
    });
  } catch (err: any) {
    const durationMs = Date.now() - startTime;
    AuditLogger.record({
      type: 'AI_SQL_REJECTED',
      sessionId,
      status: 'failure',
      durationMs,
      details: { error: err.message }
    });
    Logger.error('AI SQL generation failed', err, { sessionId, durationMs });
    if (isAiTimeoutError(err)) {
      ApiResponse.error(res, 408, 'AI_TIMEOUT', AI_TIMEOUT_USER_MESSAGE);
      return;
    }
    ApiResponse.error(res, 400, 'AI_GENERATION_FAILED', err.message || 'Failed to generate SQL with AI.');
  }
});

/**
 * POST /api/database/ai/cancel
 * Cancels an in-flight AI operation by correlation ID
 */
aiRoutes.post('/ai/cancel', (req: Request, res: Response) => {
  const correlationId = req.body?.correlationId || (req.headers['x-correlation-id'] as string);
  if (!correlationId) {
    ApiResponse.error(res, 400, 'INVALID_INPUT', 'correlationId is required to cancel request.');
    return;
  }
  const cancelled = AiCancellationRegistry.cancel(correlationId);
  res.json({
    success: true,
    cancelled,
    correlationId
  });
});

/**
 * POST /api/database/ai/explain-sql
 * Provides simple and technical explanation of a SQL query
 */
aiRoutes.post('/ai/explain-sql', async (req: Request, res: Response) => {
  try {
    const sessionId = getSessionId(req, res);
    const { sql } = req.body;

    if (!sql || typeof sql !== 'string' || !sql.trim()) {
      ApiResponse.error(res, 400, 'INVALID_INPUT', 'SQL query is required.');
      return;
    }

    const result = await AiAssistantService.explainSql(sql.trim(), sessionId);
    res.json({
      success: true,
      data: result
    });
  } catch (err: any) {
    Logger.error('AI SQL explanation failed', err);
    ApiResponse.error(res, 400, 'AI_EXPLAIN_FAILED', err.message || 'Failed to explain SQL query.');
  }
});

/**
 * POST /api/database/ai/explain-results
 * Explains query execution results based purely on returned data
 */
aiRoutes.post('/ai/explain-results', async (req: Request, res: Response) => {
  try {
    const { query, columns, rows, rowCount, executionTimeMs } = req.body;

    if (!query || !Array.isArray(columns) || !Array.isArray(rows)) {
      ApiResponse.error(res, 400, 'INVALID_INPUT', 'Query, columns, and rows are required.');
      return;
    }

    const result = await AiAssistantService.explainResults(
      query,
      columns,
      rows,
      rowCount ?? rows.length,
      executionTimeMs ?? 0
    );

    res.json({
      success: true,
      data: result
    });
  } catch (err: any) {
    Logger.error('AI results explanation failed', err);
    ApiResponse.error(res, 400, 'AI_EXPLAIN_FAILED', err.message || 'Failed to explain query results.');
  }
});

/**
 * POST /api/database/ai/fix-error
 * Diagnoses a query execution error and proposes a safe, schema-grounded fix
 */
aiRoutes.post('/ai/fix-error', async (req: Request, res: Response) => {
  try {
    const sessionId = getSessionId(req, res);
    const { failedSql, errorMessage } = req.body;

    if (!failedSql || !errorMessage) {
      ApiResponse.error(res, 400, 'INVALID_INPUT', 'Failed SQL and error message are required.');
      return;
    }

    const result = await AiAssistantService.fixSqlError(failedSql, errorMessage, sessionId);
    res.json({
      success: true,
      data: result
    });
  } catch (err: any) {
    Logger.error('AI query fix failed', err);
    ApiResponse.error(res, 400, 'AI_FIX_FAILED', err.message || 'Failed to generate query fix.');
  }
});

/**
 * POST /api/database/ai/generate-dashboard
 * Generates an executive dashboard proposal with verified, schema-grounded widgets
 */
aiRoutes.post('/ai/generate-dashboard', async (req: Request, res: Response) => {
  const sessionId = getSessionId(req, res);
  try {
    const { prompt } = req.body;

    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      ApiResponse.error(res, 400, 'INVALID_INPUT', 'Dashboard prompt is required.');
      return;
    }

    const result = await AiAssistantService.generateDashboardPlan(prompt.trim(), sessionId);
    res.json({
      success: true,
      data: result
    });
  } catch (err: any) {
    Logger.error('AI dashboard generation failed', err, { sessionId });
    ApiResponse.error(res, 400, 'AI_DASHBOARD_FAILED', err.message || 'Failed to generate dashboard plan.');
  }
});

/**
 * POST /api/database/ai/data-quality-recommendations
 * Generates AI data quality recommendations based on a profile summary
 */
aiRoutes.post('/ai/data-quality-recommendations', async (req: Request, res: Response) => {
  try {
    const { summary } = req.body;

    if (!summary) {
      ApiResponse.error(res, 400, 'INVALID_INPUT', 'Profile summary is required.');
      return;
    }

    const result = await AiAssistantService.generateDataQualityRecommendations(summary);
    res.json({
      success: true,
      data: result
    });
  } catch (err: any) {
    Logger.error('AI data quality recommendations failed', err);
    ApiResponse.error(res, 400, 'AI_DQ_FAILED', err.message || 'Failed to generate recommendations.');
  }
});
/**
 * POST /api/database/ai/dashboard-insights
 * Generates factual cross-widget insights based on actual displayed metrics
 */
aiRoutes.post('/ai/dashboard-insights', async (req: Request, res: Response) => {
  try {
    const { dashboardName, widgetSummaries } = req.body;

    if (!widgetSummaries || !Array.isArray(widgetSummaries)) {
      ApiResponse.error(res, 400, 'INVALID_INPUT', 'Widget summaries array is required.');
      return;
    }

    const result = await AiAssistantService.generateDashboardInsights(
      dashboardName || 'Executive Dashboard',
      widgetSummaries
    );
    res.json({
      success: true,
      data: result
    });
  } catch (err: any) {
    Logger.error('AI dashboard insights failed', err);
    ApiResponse.error(res, 400, 'AI_INSIGHTS_FAILED', err.message || 'Failed to generate dashboard insights.');
  }
});

