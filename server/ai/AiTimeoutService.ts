import { Logger } from '../utils/logger';

export class AiTimeoutError extends Error {
  public readonly isTimeout = true;
  constructor(message = 'The AI request took too long. Please retry or simplify the question.') {
    super(message);
    this.name = 'AiTimeoutError';
    Object.setPrototypeOf(this, AiTimeoutError.prototype);
  }
}

export const AI_TIMEOUT_USER_MESSAGE = 'The AI request took too long. Please retry or simplify the question.';

/**
 * Checks whether user question requires complex analytical reasoning
 * (e.g. multi-step calculations, profit margins, anomalies, cohort comparisons)
 */
export function isComplexAnalyticalQuestion(question: string, context?: any): boolean {
  if (!question) return false;
  const q = question.toLowerCase();

  const complexKeywords = [
    'explain why',
    'why they may need attention',
    'why they need attention',
    'and explain',
    'explain the reasons',
    'high sales but low profit',
    'low sales but high profit',
    'profit margin',
    'margin difference',
    'highest minus lowest',
    'highest and lowest',
    'root cause',
    'trend analysis',
    'correlation',
    'cohort',
    'percentage of total',
    'breakdown by',
    'year over year',
    'month over month',
    'anomalies',
    'anomaly detection',
    'compare and explain',
    'deep analysis',
    'recommendations for'
  ];

  if (complexKeywords.some(keyword => q.includes(keyword))) {
    return true;
  }

  // Multi-clause analytical questions with long descriptions
  if (q.length > 120 && (q.includes('why') || q.includes('how') || q.includes('difference') || q.includes('compare'))) {
    return true;
  }

  // Complex context (e.g., 4+ tables in schema context)
  if (context?.tables && Array.isArray(context.tables) && context.tables.length >= 4) {
    return true;
  }

  return false;
}

/**
 * Determines the AI request timeout in milliseconds.
 * Respects AI_REQUEST_TIMEOUT_MS env variable if set.
 * Uses a sensible higher timeout for complex analytical requests.
 */
export function getAiRequestTimeoutMs(options?: { isComplex?: boolean; customTimeoutMs?: number }): number {
  if (options?.customTimeoutMs && options.customTimeoutMs > 0) {
    return options.customTimeoutMs;
  }

  const envRaw = process.env.AI_REQUEST_TIMEOUT_MS;
  const envVal = envRaw ? Number(envRaw) : NaN;
  const isComplex = options?.isComplex ?? false;

  if (!isNaN(envVal) && envVal > 0) {
    if (isComplex) {
      // In fast test environments (e.g. timeout set < 5000ms), use a modest 1.5x multiplier
      if (envVal < 5000) {
        return Math.round(envVal * 1.5);
      }
      // In production/staging, ensure complex analytical queries have at least 45s-60s
      return Math.max(envVal, 45000);
    }
    return envVal;
  }

  // Default production timeouts:
  // Standard queries: 30,000 ms (30s)
  // Complex analytical queries: 60,000 ms (60s)
  return isComplex ? 60000 : 30000;
}

/**
 * Determines whether an error was caused by an AI request timeout or abort signal
 */
export function isAiTimeoutError(err: any): boolean {
  if (!err) return false;
  if (err instanceof AiTimeoutError || err.isTimeout === true) return true;

  const name = String(err.name || '');
  const message = String(err.message || err || '').toLowerCase();

  if (name === 'TimeoutError' || name === 'AbortError' || name === 'AiTimeoutError') {
    return true;
  }

  if (message.includes('deadline_exceeded') || message.includes('504')) {
    return true;
  }

  if (message.includes('the operation was aborted due to timeout')) {
    return true;
  }

  if (message.includes('the ai request took too long')) {
    return true;
  }

  if (message.includes('request timed out') || message.includes('timed out')) {
    // Exclude database statement timeouts if explicitly marked
    if (message.includes('statement timeout') || message.includes('canceling statement')) {
      return false;
    }
    return true;
  }

  if (message.includes('aborted') && (message.includes('timeout') || message.includes('signal') || message.includes('operation'))) {
    return true;
  }

  return false;
}

export type PipelineFailureCategory =
  | 'AI_TIMEOUT'
  | 'INVALID_JSON'
  | 'INVALID_SQL'
  | 'SCHEMA_VALIDATION_ERROR'
  | 'DATABASE_EXECUTION_ERROR'
  | 'PROVIDER_ERROR';

/**
 * Categorizes errors across the AI -> SQL -> Execution pipeline with distinct failure types
 */
export function classifyPipelineError(err: any, context?: { phase?: string }): PipelineFailureCategory {
  if (isAiTimeoutError(err)) {
    return 'AI_TIMEOUT';
  }

  const phase = context?.phase;
  const msg = String(err?.message || err || '').toLowerCase();

  // Database Execution Errors
  if (
    phase === 'execution' ||
    phase === 'db_execution' ||
    msg.includes('statement timeout') ||
    msg.includes('canceling statement') ||
    msg.includes('division by zero') ||
    msg.includes('sqlite_busy') ||
    msg.includes('syntax error at or near') ||
    err?.code === '57014' ||
    err?.code === '42601' ||
    err?.code === '42P01'
  ) {
    return 'DATABASE_EXECUTION_ERROR';
  }

  // Schema Validation Errors
  if (
    phase === 'schema_validation' ||
    msg.includes('unknown column') ||
    msg.includes('unknown table') ||
    msg.includes('table not found') ||
    msg.includes('schema mismatch') ||
    msg.includes('schemavalidator')
  ) {
    return 'SCHEMA_VALIDATION_ERROR';
  }

  // SQL Syntax/Safety Validation Errors
  if (
    phase === 'sql_validation' ||
    msg.includes('destructive') ||
    msg.includes('only read-only') ||
    msg.includes('multiple statements') ||
    msg.includes('forbidden keyword') ||
    msg.includes('sql validation')
  ) {
    return 'INVALID_SQL';
  }

  // Malformed JSON Errors
  if (
    phase === 'json_parsing' ||
    msg.includes('unexpected token') ||
    msg.includes('json at position') ||
    msg.includes('expected \',\' or \'}\'') ||
    msg.includes('is not valid json') ||
    msg.includes('json parse') ||
    err instanceof SyntaxError
  ) {
    return 'INVALID_JSON';
  }

  // AI Provider / API Errors (Quota, Auth, Network)
  if (
    phase === 'ai_provider' ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('429') ||
    msg.includes('api key') ||
    msg.includes('401') ||
    msg.includes('404') ||
    msg.includes('not found') ||
    msg.includes('gemini error') ||
    msg.includes('provider error')
  ) {
    return 'PROVIDER_ERROR';
  }

  return 'PROVIDER_ERROR';
}
