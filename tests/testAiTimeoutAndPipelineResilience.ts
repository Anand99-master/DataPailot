import {
  AiTimeoutError,
  AI_TIMEOUT_USER_MESSAGE,
  getAiRequestTimeoutMs,
  isAiTimeoutError,
  isComplexAnalyticalQuestion,
  classifyPipelineError
} from '../server/ai/AiTimeoutService';
import { AiAssistantService, SqlGenerationRequest } from '../server/ai/AiAssistantService';
import { AiProviderService } from '../server/ai/AiProviderService';
import { AiResponseParser } from '../server/ai/AiResponseParser';
import { ConnectionManager } from '../server/database/ConnectionManager';
import { SQLiteAdapter } from '../server/database/SQLiteAdapter';
import { DiscoveredTable } from '../server/database/DatabaseAdapter';
import { UnifiedDataLayer } from '../server/import/UnifiedDataLayer';

interface TestResult {
  name: string;
  passed: boolean;
  message?: string;
}

export async function runAiTimeoutAndPipelineResilienceTests(): Promise<TestResult[]> {
  const results: TestResult[] = [];

  function assert(name: string, condition: boolean, message?: string) {
    results.push({
      name,
      passed: condition,
      message: condition ? undefined : message || 'Assertion failed'
    });
  }

  const originalFetch = global.fetch;
  const originalEnvTimeout = process.env.AI_REQUEST_TIMEOUT_MS;

  try {
    // -------------------------------------------------------------
    // 1. Configurable AI Request Timeout & Env Var AI_REQUEST_TIMEOUT_MS
    // -------------------------------------------------------------
    delete process.env.AI_REQUEST_TIMEOUT_MS;
    const defaultStandardTimeout = getAiRequestTimeoutMs({ isComplex: false });
    const defaultComplexTimeout = getAiRequestTimeoutMs({ isComplex: true });

    assert(
      '1. Default standard timeout is 30,000ms',
      defaultStandardTimeout === 30000,
      `Expected 30000, got ${defaultStandardTimeout}`
    );

    assert(
      '2. Default complex analytical timeout is sensibly higher (60,000ms)',
      defaultComplexTimeout === 60000 && defaultComplexTimeout > defaultStandardTimeout,
      `Expected 60000 > 30000, got ${defaultComplexTimeout}`
    );

    // Test configured env variable
    process.env.AI_REQUEST_TIMEOUT_MS = '15000';
    const envStandardTimeout = getAiRequestTimeoutMs({ isComplex: false });
    const envComplexTimeout = getAiRequestTimeoutMs({ isComplex: true });

    assert(
      '3. AI_REQUEST_TIMEOUT_MS env var configures standard timeout',
      envStandardTimeout === 15000,
      `Expected 15000, got ${envStandardTimeout}`
    );

    assert(
      '4. Complex timeout respects env var with sensible higher threshold',
      envComplexTimeout >= 15000,
      `Expected >= 15000, got ${envComplexTimeout}`
    );

    // -------------------------------------------------------------
    // 2. Complex Analytical Request Identification
    // -------------------------------------------------------------
    const complexPrompt1 = 'Identify products that have high sales but low profit, and explain why they may need attention.';
    const complexPrompt2 = 'Profit margin difference (highest minus lowest)';
    const simplePrompt = 'Show all customers';

    assert(
      '5. Identifies "high sales but low profit, and explain why" as complex analytical',
      isComplexAnalyticalQuestion(complexPrompt1) === true,
      'Failed to identify complex question'
    );

    assert(
      '6. Identifies "Profit margin difference (highest minus lowest)" as complex analytical',
      isComplexAnalyticalQuestion(complexPrompt2) === true,
      'Failed to identify margin difference question'
    );

    assert(
      '7. Identifies "Show all customers" as simple query',
      isComplexAnalyticalQuestion(simplePrompt) === false,
      'Simple question incorrectly identified as complex'
    );

    // -------------------------------------------------------------
    // 3. Separate Failure Detection (Requirement 5)
    // -------------------------------------------------------------
    // 3a. Timeout error detection
    const timeoutErr1 = new AiTimeoutError();
    const timeoutErr2 = new Error('The operation was aborted due to timeout');
    const timeoutErr3 = new Error('Gemini API request timed out (DEADLINE_EXCEEDED)');
    const abortErr = new Error('AbortError: The operation was aborted');

    assert('8. Detects AiTimeoutError', isAiTimeoutError(timeoutErr1) === true);
    assert('9. Detects "operation was aborted due to timeout"', isAiTimeoutError(timeoutErr2) === true);
    assert('10. Detects DEADLINE_EXCEEDED timeout', isAiTimeoutError(timeoutErr3) === true);
    assert('11. Detects AbortError as timeout', isAiTimeoutError(abortErr) === true);

    assert(
      '12. Classifies timeout error as AI_TIMEOUT',
      classifyPipelineError(timeoutErr2) === 'AI_TIMEOUT'
    );

    // 3b. Malformed JSON error detection
    const jsonErr = new SyntaxError("Unexpected token '}' in JSON at position 296");
    assert(
      '13. Classifies JSON syntax error as INVALID_JSON',
      classifyPipelineError(jsonErr, { phase: 'json_parsing' }) === 'INVALID_JSON'
    );

    // 3c. SQL syntax/safety validation error detection
    const sqlErr = new Error('Safety validator: Destructive commands are forbidden in read-only mode');
    assert(
      '14. Classifies destructive command as INVALID_SQL',
      classifyPipelineError(sqlErr, { phase: 'sql_validation' }) === 'INVALID_SQL'
    );

    // 3d. Schema validation error detection
    const schemaErr = new Error('Schema validation error: table not found: secret_passwords');
    assert(
      '15. Classifies schema mismatch as SCHEMA_VALIDATION_ERROR',
      classifyPipelineError(schemaErr, { phase: 'schema_validation' }) === 'SCHEMA_VALIDATION_ERROR'
    );

    // 3e. Provider / Quota error detection
    const quotaErr = new Error('Gemini quota or rate limit exceeded. 429 RESOURCE_EXHAUSTED');
    assert(
      '16. Classifies quota exhaustion as PROVIDER_ERROR',
      classifyPipelineError(quotaErr, { phase: 'ai_provider' }) === 'PROVIDER_ERROR'
    );

    // 3f. Database execution error detection
    const dbErr = new Error('canceling statement due to statement timeout (code 57014)');
    assert(
      '17. Classifies database statement timeout as DATABASE_EXECUTION_ERROR',
      classifyPipelineError(dbErr, { phase: 'db_execution' }) === 'DATABASE_EXECUTION_ERROR'
    );

    // -------------------------------------------------------------
    // Set up mock database connection for pipeline tests
    // -------------------------------------------------------------
    const mockSessionId = 'test_timeout_session_' + Date.now();
    class MockResilienceAdapter {
      public readonly type = 'postgresql';
      public isConnected(): boolean { return true; }
      public async testConnection(): Promise<any> { return { success: true }; }
      public async connect(): Promise<void> {}
      public async disconnect(): Promise<void> {}
      public getDatabaseType(): string { return 'postgresql'; }
      public getCapabilities(): any { return { supportsSchemas: true, supportsJson: true, supportsTransactions: true, supportsExplain: true }; }
      public getDialect(): any { return { name: 'postgresql' }; }
      public async getDatabaseMetadata(): Promise<any> { return { database: 'test_db', version: 'PostgreSQL 16.0' }; }
      public async listSchemas(): Promise<string[]> { return ['public']; }
      public async listTables(): Promise<DiscoveredTable[]> { return this.getTables(); }
      public async getTables(): Promise<DiscoveredTable[]> {
        return [{ schema: 'public', name: 'products', type: 'BASE TABLE', approximateRowCount: 500 }];
      }
      public async getTableDetails(_schema: string, _tableName: string): Promise<any> {
        return {
          schema: 'public',
          name: 'products',
          type: 'BASE TABLE',
          columnCount: 4,
          approximateRowCount: 500,
          columns: [
            { name: 'id', dataType: 'integer', isNullable: false, isPrimaryKey: true, isForeignKey: false },
            { name: 'name', dataType: 'varchar', isNullable: false, isPrimaryKey: false, isForeignKey: false },
            { name: 'sales', dataType: 'numeric', isNullable: false, isPrimaryKey: false, isForeignKey: false },
            { name: 'profit', dataType: 'numeric', isNullable: false, isPrimaryKey: false, isForeignKey: false }
          ],
          outgoingRelationships: [],
          incomingRelationships: []
        };
      }
      public async getRelationships(): Promise<any[]> { return []; }
      public async getPrimaryKeys(): Promise<any[]> { return []; }
      public async getForeignKeys(): Promise<any[]> { return []; }
      public async getIndexes(): Promise<any[]> { return []; }
      public async query(): Promise<any> { return { rows: [], rowCount: 0, columns: [], executionTimeMs: 1 }; }
      public async explainQuery(): Promise<any> { return { rows: [], rowCount: 0, columns: [], executionTimeMs: 1 }; }
    }

    const testAdapter = new MockResilienceAdapter();
    (ConnectionManager.getInstance() as any).connections.set(mockSessionId, {
      adapter: testAdapter,
      info: { id: 'conn_resilience', type: 'postgresql', isConnected: true },
      lastActive: Date.now()
    });

    // Configure test provider
    AiProviderService.saveConfig({
      providerId: 'openai_compatible',
      model: 'test-model',
      baseUrl: 'http://localhost:9999/v1',
      apiKey: 'test-key'
    });

    // -------------------------------------------------------------
    // 4. Normal Response Test (Requirement 10)
    // -------------------------------------------------------------
    const normalAiResponse = {
      choices: [
        {
          message: {
            role: 'assistant',
            content: JSON.stringify({
              understanding: 'Find products with high sales and low profit',
              sql: 'SELECT name, sales, profit FROM products WHERE sales > 1000 AND profit < 100 ORDER BY sales DESC LIMIT 10;',
              tablesUsed: ['products'],
              explanation: 'Identifies high volume products generating poor margins.',
              assumptions: [],
              warnings: []
            })
          }
        }
      ]
    };

    global.fetch = async () => new Response(JSON.stringify(normalAiResponse), { status: 200 }) as any;

    const normalResult = await AiAssistantService.generateSql({
      question: 'Identify products that have high sales but low profit',
      sessionId: mockSessionId,
      sourceType: 'CONNECTED_DATABASE'
    });

    assert(
      '18. Normal response passes validation and returns generated SQL',
      normalResult.validationPassed === true && normalResult.sql.includes('SELECT name, sales, profit'),
      `Normal response failed: ${normalResult.explanation}`
    );

    // -------------------------------------------------------------
    // 5. Slow Response Within Timeout (Requirement 10)
    // -------------------------------------------------------------
    global.fetch = async () => {
      // Simulate slow response that resolves within timeout (e.g. 50ms vs 2000ms timeout)
      await new Promise(r => setTimeout(r, 50));
      return new Response(JSON.stringify(normalAiResponse), { status: 200 }) as any;
    };

    const slowResult = await AiAssistantService.generateSql({
      question: 'Identify products with high sales',
      sessionId: mockSessionId,
      sourceType: 'CONNECTED_DATABASE',
      timeoutMs: 2000
    });

    assert(
      '19. Slow response within timeout succeeds without abortion',
      slowResult.validationPassed === true && Boolean(slowResult.sql),
      'Slow response failed to complete within timeout'
    );

    // -------------------------------------------------------------
    // 6. Timeout Error Test (Requirement 7 & 10)
    // -------------------------------------------------------------
    global.fetch = async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    };

    const timeoutResult = await AiAssistantService.generateSql({
      question: 'Identify products that have high sales but low profit, and explain why they may need attention.',
      sessionId: mockSessionId,
      sourceType: 'CONNECTED_DATABASE'
    });

    assert(
      '20. Timeout does not crash and marks isTimeout = true',
      timeoutResult.isTimeout === true,
      `Expected isTimeout true, got ${timeoutResult.isTimeout}`
    );

    assert(
      '21. Shows required timeout message: "The AI request took too long. Please retry or simplify the question."',
      timeoutResult.explanation === AI_TIMEOUT_USER_MESSAGE || timeoutResult.warnings.includes(AI_TIMEOUT_USER_MESSAGE),
      `Expected "${AI_TIMEOUT_USER_MESSAGE}", got: "${timeoutResult.explanation}"`
    );

    // -------------------------------------------------------------
    // 7. Malformed JSON Test (Requirement 10)
    // -------------------------------------------------------------
    const malformedContent = `
    {
      "understanding": "Products with low profit margins",
      "sql": "SELECT name, profit FROM products ORDER BY profit ASC LIMIT 5;",
      "tablesUsed": ["products"],
      "explanation": "Calculates profit margin difference'
    `; // Missing closing brace, unescaped quote

    global.fetch = async () => new Response(JSON.stringify({
      choices: [{ message: { role: 'assistant', content: malformedContent } }]
    }), { status: 200 }) as any;

    const malformedResult = await AiAssistantService.generateSql({
      question: 'Profit margin difference (highest minus lowest)',
      sessionId: mockSessionId,
      sourceType: 'CONNECTED_DATABASE'
    });

    assert(
      '22. Malformed JSON does not crash and preserves valid SQL',
      malformedResult.sql.includes('SELECT name, profit FROM products'),
      `SQL was not preserved: ${malformedResult.sql}`
    );

    assert(
      '23. Malformed JSON does not expose raw JSON syntax error to user',
      !malformedResult.explanation.includes('SyntaxError') && !malformedResult.explanation.includes('at position'),
      `Raw JSON error exposed: ${malformedResult.explanation}`
    );

    // -------------------------------------------------------------
    // 8. Valid SQL with Slow Metadata Generation (Requirement 8 & 10)
    // -------------------------------------------------------------
    // Stage 1 provides valid SQL, Stage 2 (metadata generation) times out
    global.fetch = async () => new Response(JSON.stringify(normalAiResponse), { status: 200 }) as any;

    const slowMetadataResult = await AiAssistantService.generateSqlWithMetadata(
      {
        question: 'Identify products that have high sales but low profit, and explain why they may need attention.',
        sessionId: mockSessionId,
        sourceType: 'CONNECTED_DATABASE',
        timeoutMs: 100 // Very short timeout for metadata step
      },
      async (sql: string) => {
        // Metadata generation is slow and exceeds timeout
        await new Promise(r => setTimeout(r, 300));
        return {
          explanation: 'Detailed metadata breakdown'
        };
      }
    );

    assert(
      '24. Valid SQL with slow metadata generation preserves valid SQL',
      slowMetadataResult.validationPassed === true && slowMetadataResult.sql.includes('SELECT name, sales, profit'),
      `Valid SQL was lost: ${slowMetadataResult.sql}`
    );

    assert(
      '25. Valid SQL with slow metadata generation informs user of timeout',
      slowMetadataResult.isTimeout === true && slowMetadataResult.warnings.includes(AI_TIMEOUT_USER_MESSAGE),
      `Expected timeout warning, got: ${slowMetadataResult.warnings.join(', ')}`
    );

    // -------------------------------------------------------------
    // 9. Preserve SQL from Conversation History on Timeout (Requirement 8)
    // -------------------------------------------------------------
    global.fetch = async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    };

    const historyWithValidSql = [
      {
        role: 'user' as const,
        content: 'Show high sales products'
      },
      {
        role: 'assistant' as const,
        content: 'Here are the high sales products',
        sql: 'SELECT name, sales FROM products WHERE sales > 5000;'
      }
    ];

    const followUpTimeoutResult = await AiAssistantService.generateSql({
      question: 'Identify products that have high sales but low profit, and explain why they may need attention.',
      sessionId: mockSessionId,
      sourceType: 'CONNECTED_DATABASE',
      conversationHistory: historyWithValidSql
    });

    assert(
      '26. Preserves previously generated valid SQL from conversation history on timeout',
      followUpTimeoutResult.sql === 'SELECT name, sales FROM products WHERE sales > 5000;',
      `Expected preserved SQL, got: "${followUpTimeoutResult.sql}"`
    );

    assert(
      '27. Sets validationPassed = true when preserving valid history SQL',
      followUpTimeoutResult.validationPassed === true,
      `Expected validationPassed true, got: ${followUpTimeoutResult.validationPassed}`
    );

    assert(
      '28. Includes timeout warning when preserving history SQL',
      followUpTimeoutResult.warnings.includes(AI_TIMEOUT_USER_MESSAGE),
      `Expected timeout message in warnings, got: ${followUpTimeoutResult.warnings.join('; ')}`
    );

    // -------------------------------------------------------------
    // 10. Provider Error Handling (Requirement 10)
    // -------------------------------------------------------------
    global.fetch = async () => {
      return new Response(JSON.stringify({
        error: {
          message: 'Rate limit exceeded: 429 RESOURCE_EXHAUSTED',
          type: 'insufficient_quota'
        }
      }), { status: 429 }) as any;
    };

    let providerErrorCaught = false;
    try {
      await AiAssistantService.generateSql({
        question: 'Show all products',
        sessionId: mockSessionId,
        sourceType: 'CONNECTED_DATABASE'
      });
    } catch (err: any) {
      providerErrorCaught = true;
      assert(
        '29. Provider error (429) is detected as PROVIDER_ERROR and not timeout',
        classifyPipelineError(err, { phase: 'ai_provider' }) === 'PROVIDER_ERROR',
        `Classified as: ${classifyPipelineError(err)}`
      );
    }
    assert('30. Provider error was thrown or handled cleanly', providerErrorCaught === true);

    // -------------------------------------------------------------
    // 11. Database Execution Error Handling (Requirement 10)
    // -------------------------------------------------------------
    const dbExecutionErr = new Error('SQLite execution error: no such column: nonexistent_col');
    const dbClassification = classifyPipelineError(dbExecutionErr, { phase: 'db_execution' });

    assert(
      '31. Database execution error is categorized as DATABASE_EXECUTION_ERROR',
      dbClassification === 'DATABASE_EXECUTION_ERROR',
      `Expected DATABASE_EXECUTION_ERROR, got: ${dbClassification}`
    );

    // -------------------------------------------------------------
    // 12. Timeout in explainSql Preserves Query (Requirement 8)
    // -------------------------------------------------------------
    global.fetch = async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    };

    const explainSqlResult = await AiAssistantService.explainSql(
      'SELECT name, profit FROM products WHERE profit < 0;',
      mockSessionId
    );

    assert(
      '32. explainSql preserves query and returns friendly timeout explanation',
      explainSqlResult.simpleExplanation === AI_TIMEOUT_USER_MESSAGE &&
      explainSqlResult.technicalExplanation.includes('preserved'),
      `Failed to handle timeout in explainSql: ${explainSqlResult.simpleExplanation}`
    );

    // -------------------------------------------------------------
    // 13. Timeout in explainResults Handles Timeout Gracefully
    // -------------------------------------------------------------
    const explainResultsResult = await AiAssistantService.explainResults(
      'SELECT name, profit FROM products;',
      [{ name: 'name' }, { name: 'profit' }],
      [{ name: 'Widget A', profit: -25 }],
      1,
      12
    );

    assert(
      '33. explainResults returns friendly timeout message on timeout',
      explainResultsResult.summary === AI_TIMEOUT_USER_MESSAGE,
      `Expected timeout message in explainResults, got: ${explainResultsResult.summary}`
    );

    // -------------------------------------------------------------
    // 14. Detailed Timing Instrumentation Tests
    // -------------------------------------------------------------
    global.fetch = async () => new Response(JSON.stringify(normalAiResponse), { status: 200 }) as any;

    const testCorrelationId = 'corr_test_instrumentation_' + Date.now();
    const instrumentedResult = await AiAssistantService.generateSql({
      question: 'Identify products that have high sales but low profit, and explain why they may need attention.',
      sessionId: mockSessionId,
      sourceType: 'CONNECTED_DATABASE',
      correlationId: testCorrelationId
    });

    assert(
      '34. Timing report is returned in timingSummary',
      Boolean(instrumentedResult.timingSummary),
      'timingSummary was missing from result'
    );

    const timing = instrumentedResult.timingSummary!;

    assert(
      '35. Timing report preserves correlationId',
      timing.correlationId === testCorrelationId,
      `Expected correlationId ${testCorrelationId}, got: ${timing.correlationId}`
    );

    assert(
      '36. Timing report reports provider, model, and timeout value',
      timing.provider === 'openai_compatible' &&
      timing.model === 'test-model' &&
      typeof timing.timeoutMs === 'number' && timing.timeoutMs > 0,
      `Provider/Model/Timeout missing: ${JSON.stringify(timing)}`
    );

    assert(
      '37. Timing report includes prompt size and estimated token count',
      Boolean(timing.promptStats) &&
      timing.promptStats!.charLength > 0 &&
      timing.promptStats!.estimatedTokens > 0,
      `Prompt stats invalid: ${JSON.stringify(timing.promptStats)}`
    );

    assert(
      '38. Timing report includes schema/context size',
      Boolean(timing.schemaStats) &&
      timing.schemaStats!.tableCount === 1 &&
      timing.schemaStats!.contextCharLength > 0,
      `Schema stats invalid: ${JSON.stringify(timing.schemaStats)}`
    );

    assert(
      '39. Timing report distinguishes all 6 categories (PROVIDER_WAIT, CONTEXT_BUILD, JSON_PARSE, SQL_VALIDATION, SQL_EXECUTION, INSIGHT_GENERATION)',
      timing.categoryDurationsMs !== undefined &&
      'PROVIDER_WAIT' in timing.categoryDurationsMs &&
      'CONTEXT_BUILD' in timing.categoryDurationsMs &&
      'JSON_PARSE' in timing.categoryDurationsMs &&
      'SQL_VALIDATION' in timing.categoryDurationsMs &&
      'SQL_EXECUTION' in timing.categoryDurationsMs &&
      'INSIGHT_GENERATION' in timing.categoryDurationsMs,
      `Categories missing in: ${JSON.stringify(timing.categoryDurationsMs)}`
    );

    assert(
      '40. Timing report contains stage timings for all 13 pipeline stages',
      timing.stageTimingsMs !== undefined &&
      typeof timing.stageTimingsMs.requestStart === 'number' &&
      typeof timing.stageTimingsMs.contextSchemaPreparation === 'number' &&
      typeof timing.stageTimingsMs.promptConstruction === 'number' &&
      typeof timing.stageTimingsMs.providerRequestStart === 'number' &&
      typeof timing.stageTimingsMs.timeToFirstResponse === 'number' &&
      typeof timing.stageTimingsMs.fullProviderResponse === 'number' &&
      typeof timing.stageTimingsMs.jsonParsing === 'number' &&
      typeof timing.stageTimingsMs.sqlExtraction === 'number' &&
      typeof timing.stageTimingsMs.sqlValidation === 'number' &&
      typeof timing.stageTimingsMs.sqlRepair === 'number' &&
      typeof timing.stageTimingsMs.databaseExecution === 'number' &&
      typeof timing.stageTimingsMs.insightGeneration === 'number' &&
      typeof timing.stageTimingsMs.finalResponseConstruction === 'number',
      `Stage timings incomplete: ${JSON.stringify(timing.stageTimingsMs)}`
    );

    assert(
      '41. Timing report identifies primary bottleneck and diagnostics message',
      Boolean(timing.primaryBottleneck) &&
      typeof timing.bottleneckPercentage === 'number' &&
      Boolean(timing.diagnosticsMessage),
      `Bottleneck diagnosis missing: ${JSON.stringify(timing)}`
    );

    // -------------------------------------------------------------
    // 15. Timing Instrumenter Security Sanitization Test
    // -------------------------------------------------------------
    const { AiPipelineTimingInstrumenter } = await import('../server/ai/AiPipelineTimingInstrumenter');
    const instrumenterSanitize = new AiPipelineTimingInstrumenter({
      question: 'Find user WHERE password=SuperSecret123 AND apiKey=SECRETKEY999'
    });
    const sanitizedReport = instrumenterSanitize.finalize(true);

    assert(
      '42. Timing instrumentation never logs passwords or secrets in question preview',
      !sanitizedReport.questionPreview.includes('SuperSecret123') &&
      !sanitizedReport.questionPreview.includes('SECRETKEY999') &&
      sanitizedReport.questionPreview.includes('password=***'),
      `Secret was not sanitized: ${sanitizedReport.questionPreview}`
    );

    // -------------------------------------------------------------
    // 16. Timing Report on Timeout Failure Test
    // -------------------------------------------------------------
    global.fetch = async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    };

    const timedOutGeneration = await AiAssistantService.generateSql({
      question: 'Identify products that have high sales but low profit, and explain why they may need attention.',
      sessionId: mockSessionId,
      sourceType: 'CONNECTED_DATABASE'
    });

    assert(
      '43. Timing report is returned even when request times out',
      Boolean(timedOutGeneration.timingSummary) &&
      timedOutGeneration.timingSummary!.success === false,
      `Expected timingSummary with success=false on timeout, got: ${JSON.stringify(timedOutGeneration.timingSummary)}`
    );

    assert(
      '44. Diagnostics message highlights timeout threshold',
      timedOutGeneration.timingSummary!.diagnosticsMessage.includes('timeout threshold'),
      `Diagnostics message should mention timeout: ${timedOutGeneration.timingSummary?.diagnosticsMessage}`
    );

    // -------------------------------------------------------------
    // 17. Imported Dataset Timing Instrumentation Test
    // -------------------------------------------------------------
    const udl = UnifiedDataLayer.getInstance();
    const importedSessionId = 'test_ds_timing_session_' + Date.now();
    const importedDs = await udl.registerDataset(importedSessionId, {
      sourceName: 'sales_data',
      fileType: 'CSV',
      columns: [
        { name: 'product', dataType: 'TEXT', originalType: 'string' } as any,
        { name: 'sales', dataType: 'NUMERIC', originalType: 'number' } as any,
        { name: 'profit', dataType: 'NUMERIC', originalType: 'number' } as any
      ],
      rows: [
        { product: 'A', sales: 500, profit: 10 },
        { product: 'B', sales: 1200, profit: -50 }
      ]
    });

    global.fetch = async () => new Response(JSON.stringify(normalAiResponse), { status: 200 }) as any;

    const datasetTimingResult = await AiAssistantService.generateSql({
      question: 'Identify products that have high sales but low profit',
      sessionId: importedSessionId,
      datasetId: importedDs.datasetId,
      selectedTable: { schema: 'imported', name: importedDs.tableName },
      sourceType: 'IMPORTED_DATASET'
    });

    assert(
      '45. Imported dataset SQL generation returns detailed timingSummary',
      Boolean(datasetTimingResult.timingSummary) &&
      datasetTimingResult.timingSummary!.stageTimingsMs.contextSchemaPreparation >= 0 &&
      datasetTimingResult.timingSummary!.categoryDurationsMs.PROVIDER_WAIT >= 0,
      `Imported dataset timing summary missing: ${JSON.stringify(datasetTimingResult.timingSummary)}`
    );

  } finally {
    global.fetch = originalFetch;
    if (originalEnvTimeout !== undefined) {
      process.env.AI_REQUEST_TIMEOUT_MS = originalEnvTimeout;
    } else {
      delete process.env.AI_REQUEST_TIMEOUT_MS;
    }

    // Restore default Gemini configuration
    AiProviderService.saveConfig({
      providerId: 'gemini',
      model: 'gemini-3.8-flash'
    });
  }

  return results;
}
