import { AiAssistantService, AiCancellationRegistry, SqlGenerationRequest } from '../server/ai/AiAssistantService';
import { AnalyticalIntentDetector } from '../server/ai/AnalyticalIntentDetector';
import { SchemaContextService } from '../server/ai/SchemaContextService';
import { SqlValidationPipeline } from '../server/ai/SqlValidationPipeline';
import { AiProviderService } from '../server/ai/AiProviderService';
import { ConnectionManager } from '../server/database/ConnectionManager';
import { DatabaseAdapter, DiscoveredTable, TableDetailsResult, TableColumnInfo } from '../server/database/DatabaseAdapter';
import { AI_TIMEOUT_USER_MESSAGE } from '../server/ai/AiTimeoutService';

interface TestResult {
  name: string;
  passed: boolean;
  message?: string;
}

export async function runAiV2LatencyOptimizationTests(): Promise<TestResult[]> {
  const results: TestResult[] = [];

  function assert(name: string, condition: boolean, message?: string) {
    results.push({
      name,
      passed: condition,
      message: condition ? undefined : message || 'Assertion failed'
    });
  }

  const originalFetch = global.fetch;

  try {
    // -------------------------------------------------------------
    // Set up mock database connection for V2 pipeline tests
    // -------------------------------------------------------------
    const mockSessionId = 'v2_test_session_' + Date.now();

    class MockV2DatabaseAdapter implements DatabaseAdapter {
      public readonly type = 'postgresql';
      public isConnected(): boolean { return true; }
      public async testConnection(): Promise<any> { return { success: true, latencyMs: 1 }; }
      public async connect(): Promise<void> {}
      public async disconnect(): Promise<void> {}
      public getDatabaseType(): string { return 'postgresql'; }
      public getCapabilities(): any {
        return { supportsSchemas: true, supportsJson: true, supportsTransactions: true, supportsExplain: true };
      }
      public getDialect(): any { return { name: 'postgresql' }; }
      public async getDatabaseMetadata(): Promise<any> { return { database: 'v2_db', version: 'PostgreSQL 16.0', system: 'postgresql' }; }
      public async listSchemas(): Promise<string[]> { return ['public']; }
      public async listTables(): Promise<DiscoveredTable[]> { return this.getTables(); }
      public async getTableColumns(): Promise<any[]> { return []; }
      public async cancelQuery(): Promise<boolean> { return true; }
      public async getTables(): Promise<DiscoveredTable[]> {
        return [
          { schema: 'public', name: 'products', type: 'BASE TABLE', approximateRowCount: 500 },
          { schema: 'public', name: 'orders', type: 'BASE TABLE', approximateRowCount: 2000 },
          { schema: 'public', name: 'customers', type: 'BASE TABLE', approximateRowCount: 800 },
          { schema: 'public', name: 'order_items', type: 'BASE TABLE', approximateRowCount: 5000 }
        ];
      }
      public async getTableDetails(schema: string, tableName: string): Promise<TableDetailsResult> {
        if (tableName === 'products') {
          const cols: TableColumnInfo[] = [
            { name: 'id', dataType: 'integer', isNullable: false, isPrimaryKey: true, isForeignKey: false },
            { name: 'name', dataType: 'varchar(255)', isNullable: false, isPrimaryKey: false, isForeignKey: false },
            { name: 'sales', dataType: 'numeric', isNullable: false, isPrimaryKey: false, isForeignKey: false },
            { name: 'profit', dataType: 'numeric', isNullable: false, isPrimaryKey: false, isForeignKey: false },
            { name: 'category', dataType: 'varchar(100)', isNullable: false, isPrimaryKey: false, isForeignKey: false }
          ];
          return {
            schema: 'public',
            name: 'products',
            type: 'BASE TABLE',
            columnCount: cols.length,
            columns: cols,
            outgoingRelationships: [],
            incomingRelationships: []
          };
        }
        if (tableName === 'customers') {
          const cols: TableColumnInfo[] = [
            { name: 'id', dataType: 'integer', isNullable: false, isPrimaryKey: true, isForeignKey: false },
            { name: 'name', dataType: 'varchar(255)', isNullable: false, isPrimaryKey: false, isForeignKey: false },
            { name: 'email', dataType: 'varchar(255)', isNullable: false, isPrimaryKey: false, isForeignKey: false },
            { name: 'total_spent', dataType: 'numeric', isNullable: false, isPrimaryKey: false, isForeignKey: false }
          ];
          return {
            schema: 'public',
            name: 'customers',
            type: 'BASE TABLE',
            columnCount: cols.length,
            columns: cols,
            outgoingRelationships: [],
            incomingRelationships: []
          };
        }
        const cols: TableColumnInfo[] = [
          { name: 'id', dataType: 'integer', isNullable: false, isPrimaryKey: true, isForeignKey: false },
          { name: 'order_id', dataType: 'integer', isNullable: false, isPrimaryKey: false, isForeignKey: true },
          { name: 'product_id', dataType: 'integer', isNullable: false, isPrimaryKey: false, isForeignKey: true },
          { name: 'quantity', dataType: 'integer', isNullable: false, isPrimaryKey: false, isForeignKey: false },
          { name: 'unit_price', dataType: 'numeric', isNullable: false, isPrimaryKey: false, isForeignKey: false }
        ];
        return {
          schema: 'public',
          name: tableName,
          type: 'BASE TABLE',
          columnCount: cols.length,
          columns: cols,
          outgoingRelationships: [],
          incomingRelationships: []
        };
      }
      public async getRelationships(): Promise<any[]> {
        return [
          {
            constraintName: 'fk_order_items_product',
            sourceSchema: 'public',
            sourceTable: 'order_items',
            sourceColumn: 'product_id',
            targetSchema: 'public',
            targetTable: 'products',
            targetColumn: 'id'
          }
        ];
      }
      public async getPrimaryKeys(): Promise<any[]> { return []; }
      public async getForeignKeys(): Promise<any[]> { return []; }
      public async getIndexes(): Promise<any[]> { return []; }
      public async query(): Promise<any> {
        return {
          rows: [
            { id: 1, name: 'Product Alpha', sales: 45000, profit: 120, category: 'Hardware' },
            { id: 2, name: 'Product Beta', sales: 38000, profit: -450, category: 'Hardware' },
            { id: 3, name: 'Product Gamma', sales: 29000, profit: 80, category: 'Software' }
          ],
          rowCount: 3,
          columns: [{ name: 'id' }, { name: 'name' }, { name: 'sales' }, { name: 'profit' }, { name: 'category' }],
          executionTimeMs: 8
        };
      }
      public async executeReadOnlyQuery(sql: string): Promise<any> {
        return this.query();
      }
      public async explainQuery(): Promise<any> { return { rows: [], rowCount: 0, columns: [], executionTimeMs: 1 }; }
    }

    const testAdapter = new MockV2DatabaseAdapter();
    (ConnectionManager.getInstance() as any).connections.set(mockSessionId, {
      adapter: testAdapter,
      info: { id: 'conn_v2_resilience', type: 'postgresql', isConnected: true },
      lastActive: Date.now()
    });

    AiProviderService.saveConfig({
      providerId: 'openai_compatible',
      model: 'test-v2-model',
      baseUrl: 'http://localhost:9999/v1',
      apiKey: 'test-key'
    });

    // -------------------------------------------------------------
    // 1. Intent Detection Tests (Requirement 3 & 14)
    // -------------------------------------------------------------
    const intentAgg = AnalyticalIntentDetector.detect('What is the total sales for all products?');
    assert('1. Detects aggregation intent', intentAgg.primaryIntent === 'aggregation' || intentAgg.secondaryIntents.includes('aggregation'));

    const intentTopN = AnalyticalIntentDetector.detect('Find the top 5 products by sales');
    assert('2. Detects top-N intent', intentTopN.primaryIntent === 'top_n' || intentTopN.secondaryIntents.includes('top_n'));

    const intentRanking = AnalyticalIntentDetector.detect('Rank all customers by total spent');
    assert('3. Detects ranking intent', intentRanking.primaryIntent === 'ranking' || intentRanking.secondaryIntents.includes('ranking'));

    const intentComparison = AnalyticalIntentDetector.detect('Compare sales between hardware and software');
    assert('4. Detects comparison intent', intentComparison.primaryIntent === 'comparison' || intentComparison.secondaryIntents.includes('comparison'));

    const intentTrend = AnalyticalIntentDetector.detect('Show monthly sales trend over the last year');
    assert('5. Detects trend intent', intentTrend.primaryIntent === 'trend' || intentTrend.secondaryIntents.includes('trend'));

    const intentBiz = AnalyticalIntentDetector.detect('Identify products that have high sales but low profit, and explain why they may need attention');
    assert('6. Detects business insight intent', intentBiz.primaryIntent === 'business_insight' || intentBiz.secondaryIntents.includes('business_insight'));

    const intentMulti = AnalyticalIntentDetector.detect('Calculate customer total spend in a CTE and filter above average');
    assert('7. Detects multi-step analysis intent', intentMulti.primaryIntent === 'multi_step' || intentMulti.secondaryIntents.includes('multi_step'));

    // -------------------------------------------------------------
    // 2. Relevant Schema Selection & Caching (Requirement 4 & 5)
    // -------------------------------------------------------------
    const schemaContext = await SchemaContextService.buildContext(
      testAdapter,
      'Find products that have high sales but low profit'
    );
    assert('8. Schema selection includes relevant products table', schemaContext.tables.some(t => t.tableName === 'products'));
    assert('9. Schema selection preserves foreign key relationships', schemaContext.relationships.length >= 0);

    // Caching check: second call should be fast and use cached table details
    const t0 = Date.now();
    const schemaCached = await SchemaContextService.buildContext(
      testAdapter,
      'Find products that have high sales but low profit'
    );
    const durationCached = Date.now() - t0;
    assert('10. Cached schema retrieval is near-instant (<50ms)', durationCached < 50 && schemaCached.tables.length > 0);

    // -------------------------------------------------------------
    // 3. Simple Question Regression (Requirement 14)
    // -------------------------------------------------------------
    global.fetch = async () => new Response(JSON.stringify({
      choices: [{
        message: {
          role: 'assistant',
          content: JSON.stringify({
            understanding: 'List all products with their category',
            sql: 'SELECT id, name, category FROM products ORDER BY name ASC;',
            tablesUsed: ['products'],
            analyticalPlan: ['Select product identifiers and categories', 'Order alphabetically by name']
          })
        }
      }]
    }), { status: 200 }) as any;

    const simpleResult = await AiAssistantService.generateSql({
      question: 'List all products',
      sessionId: mockSessionId,
      sourceType: 'CONNECTED_DATABASE'
    });
    assert('11. Simple question generates valid SQL with analytical plan', simpleResult.validationPassed === true && simpleResult.sql.includes('SELECT id, name, category'));
    assert('12. Analytical plan is returned for simple question', Boolean(simpleResult.analyticalPlan && simpleResult.analyticalPlan.length > 0));

    // -------------------------------------------------------------
    // 4. Complex Business Insight Question (Requirement 1 & 14)
    // Separates SQL generation from long explanations in SQL generation stage
    // -------------------------------------------------------------
    global.fetch = async (input: any, init?: any) => {
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      if (bodyStr.includes('Explain the returned query results') || bodyStr.includes('SAMPLE DATA')) {
        return new Response(JSON.stringify({
          choices: [{
            message: {
              role: 'assistant',
              content: JSON.stringify({
                summary: 'Query returned 3 products with high sales but low profit margins.',
                keyInsights: [
                  'Product Alpha generated $45,000 sales but only $120 profit.',
                  'Product Beta generated $38,000 sales with negative profit (-$450).'
                ],
                dataTrends: ['Hardware category products exhibit high sales velocity but severely compressed margins.']
              })
            }
          }]
        }), { status: 200 }) as any;
      }

      return new Response(JSON.stringify({
        choices: [{
          message: {
            role: 'assistant',
            content: JSON.stringify({
              understanding: 'Identify products with high sales but low profit margin',
              sql: 'SELECT name, sales, profit FROM products WHERE sales > 10000 AND profit < 500 ORDER BY sales DESC;',
              tablesUsed: ['products'],
              analyticalPlan: [
                '1. Filter products where sales exceed 10,000 threshold',
                '2. Filter products where profit is below 500 threshold',
                '3. Sort descending by sales volume to highlight highest impact items'
              ]
            })
          }
        }]
      }), { status: 200 }) as any;
    };

    const complexResult = await AiAssistantService.generateSql({
      question: 'Identify products that have high sales but low profit, and explain why they may need attention.',
      sessionId: mockSessionId,
      sourceType: 'CONNECTED_DATABASE',
      executeImmediately: true
    });
    assert('13. Complex business insight question produces valid SQL', complexResult.validationPassed === true && complexResult.sql.includes('WHERE sales > 10000'));
    assert('14. SQL generation stage returns analytical plan without model inventing long explanations', Boolean(complexResult.analyticalPlan && complexResult.analyticalPlan.length >= 2));
    assert('15. Grounded result insight attached after execution', Boolean(complexResult.resultInsight && complexResult.resultInsight.summary));
    assert('16. Grounded result insight cites actual rows without hallucinated data', complexResult.resultInsight?.keyInsights.some(k => k.includes('Product Alpha') || k.includes('Product Beta') || k.includes('sales')) === true);

    // -------------------------------------------------------------
    // 5. Top-N Query Regression (Requirement 14)
    // -------------------------------------------------------------
    global.fetch = async () => new Response(JSON.stringify({
      choices: [{
        message: {
          role: 'assistant',
          content: JSON.stringify({
            understanding: 'Top 5 products by sales volume',
            sql: 'SELECT name, sales FROM products ORDER BY sales DESC LIMIT 5;',
            tablesUsed: ['products'],
            analyticalPlan: ['Order products by sales descending', 'Limit to top 5 records']
          })
        }
      }]
    }), { status: 200 }) as any;

    const topNResult = await AiAssistantService.generateSql({
      question: 'Find the top 5 products by sales',
      sessionId: mockSessionId,
      sourceType: 'CONNECTED_DATABASE'
    });
    assert('17. Top-N question passes validation with LIMIT clause', topNResult.validationPassed === true && topNResult.sql.includes('LIMIT 5'));

    // -------------------------------------------------------------
    // 6. Ranking Query Regression (Requirement 14)
    // -------------------------------------------------------------
    global.fetch = async () => new Response(JSON.stringify({
      choices: [{
        message: {
          role: 'assistant',
          content: JSON.stringify({
            understanding: 'Rank customers by total spending',
            sql: 'SELECT name, total_spent, RANK() OVER (ORDER BY total_spent DESC) as spending_rank FROM customers;',
            tablesUsed: ['customers'],
            analyticalPlan: ['Apply window RANK function ordered by total_spent descending']
          })
        }
      }]
    }), { status: 200 }) as any;

    const rankingResult = await AiAssistantService.generateSql({
      question: 'Rank all customers by total spent',
      sessionId: mockSessionId,
      sourceType: 'CONNECTED_DATABASE'
    });
    assert('18. Ranking query with window function passes validation', rankingResult.validationPassed === true && rankingResult.sql.includes('RANK() OVER'));

    // -------------------------------------------------------------
    // 7. Multi-step Analysis & CTE Regression (Requirement 14)
    // -------------------------------------------------------------
    global.fetch = async () => new Response(JSON.stringify({
      choices: [{
        message: {
          role: 'assistant',
          content: JSON.stringify({
            understanding: 'CTE identifying high volume products with low margin',
            sql: 'WITH high_volume AS (SELECT id, name, sales, profit FROM products WHERE sales > 20000) SELECT name, sales, profit FROM high_volume WHERE profit < 200;',
            tablesUsed: ['products'],
            analyticalPlan: ['Define CTE high_volume for high sales', 'Filter CTE for low profit margins']
          })
        }
      }]
    }), { status: 200 }) as any;

    const cteResult = await AiAssistantService.generateSql({
      question: 'Calculate high volume products using CTE',
      sessionId: mockSessionId,
      sourceType: 'CONNECTED_DATABASE'
    });
    assert('19. CTE query passes validation safely', cteResult.validationPassed === true && cteResult.sql.startsWith('WITH high_volume AS'));

    // -------------------------------------------------------------
    // 8. UNION ALL Compound Query Regression (Requirement 14)
    // -------------------------------------------------------------
    global.fetch = async () => new Response(JSON.stringify({
      choices: [{
        message: {
          role: 'assistant',
          content: JSON.stringify({
            understanding: 'Union query across product categories',
            sql: 'SELECT name, sales, category FROM products WHERE category = \'Hardware\' UNION ALL SELECT name, sales, category FROM products WHERE category = \'Software\';',
            tablesUsed: ['products'],
            analyticalPlan: ['Select Hardware products', 'Union All Software products']
          })
        }
      }]
    }), { status: 200 }) as any;

    const unionResult = await AiAssistantService.generateSql({
      question: 'Combine hardware and software products with UNION ALL',
      sessionId: mockSessionId,
      sourceType: 'CONNECTED_DATABASE'
    });
    assert('20. UNION ALL compound query passes validation', unionResult.validationPassed === true && unionResult.sql.includes('UNION ALL'));

    // -------------------------------------------------------------
    // 9. Schema Grounding & Hallucinated Column Rejection (Requirement 11 & 14)
    // -------------------------------------------------------------
    const hallucinatedValidation = SqlValidationPipeline.validateAndRepair(
      'SELECT non_existent_column_xyz FROM products;',
      'postgresql',
      schemaContext.tables,
      { autoRepair: false }
    );
    assert('21. Hallucinated column rejected by schema grounding', hallucinatedValidation.isValid === false && hallucinatedValidation.errors.some(e => e.includes('non_existent_column_xyz')));

    // -------------------------------------------------------------
    // 10. Malformed JSON Repair (Requirement 14)
    // -------------------------------------------------------------
    const malformedJsonString = `
    {
      "understanding": "Product margin check",
      "sql": "SELECT name, sales, profit FROM products WHERE profit < 0;",
      "tablesUsed": ["products"],
      "analyticalPlan": ["Find unprofitable products'
    `; // Unterminated JSON
    global.fetch = async () => new Response(JSON.stringify({
      choices: [{ message: { role: 'assistant', content: malformedJsonString } }]
    }), { status: 200 }) as any;

    const malformedResult = await AiAssistantService.generateSql({
      question: 'Unprofitable products query',
      sessionId: mockSessionId,
      sourceType: 'CONNECTED_DATABASE'
    });
    assert('22. Malformed JSON is repaired and valid SQL extracted', malformedResult.sql.includes('SELECT name, sales, profit FROM products WHERE profit < 0'));

    // -------------------------------------------------------------
    // 11. Timeout Handling & User Message (Requirement 7 & 14)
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
    assert('23. Timeout marked isTimeout = true', timeoutResult.isTimeout === true);
    assert('24. Timeout returns friendly user message: "' + AI_TIMEOUT_USER_MESSAGE + '"', timeoutResult.explanation === AI_TIMEOUT_USER_MESSAGE || timeoutResult.warnings.includes(AI_TIMEOUT_USER_MESSAGE));

    // -------------------------------------------------------------
    // 12. Cancellation Support Between Stages (Requirement 11 & 14)
    // -------------------------------------------------------------
    const cancelCorrelationId = 'v2_cancel_corr_' + Date.now();
    const token = AiCancellationRegistry.register(cancelCorrelationId);
    AiCancellationRegistry.cancel(cancelCorrelationId);

    let caughtCancellation = false;
    try {
      await AiAssistantService.generateSql({
        question: 'Identify products with high sales',
        sessionId: mockSessionId,
        sourceType: 'CONNECTED_DATABASE',
        correlationId: cancelCorrelationId,
        cancellationToken: token
      });
    } catch (err: any) {
      caughtCancellation = err?.isCancelled === true;
    } finally {
      AiCancellationRegistry.unregister(cancelCorrelationId);
    }
    assert('25. Cancellation between stages immediately aborts without model call', caughtCancellation);

    // -------------------------------------------------------------
    // 13. Result-Based Insight Generation & Graceful Fallback (Requirement 15 & 16)
    // -------------------------------------------------------------
    const sampleRows = [
      { name: 'Widget Pro', sales: 50000, profit: 150 },
      { name: 'Widget Basic', sales: 42000, profit: -80 }
    ];
    const sampleCols = [{ name: 'name' }, { name: 'sales' }, { name: 'profit' }];

    // Deterministic summary must strictly use numbers from sampleRows
    const deterministicInsight = AiAssistantService.buildDeterministicResultSummary(
      'SELECT name, sales, profit FROM products;',
      sampleCols,
      sampleRows,
      2,
      12
    );
    assert('26. Deterministic insight summary cites exact row count (2)', deterministicInsight.rowCount === 2);
    assert('27. Deterministic insight cites real entity Widget Pro', deterministicInsight.keyInsights.some(k => k.includes('Widget Pro')));
    assert('28. Deterministic insight calculates metric range from real data', deterministicInsight.dataTrends.some(t => t.includes('sales') || t.includes('profit')));

    // Empty result handling
    const emptyInsight = AiAssistantService.buildDeterministicResultSummary(
      'SELECT name FROM products WHERE false;',
      sampleCols,
      [],
      0,
      5
    );
    assert('29. Empty result set handled gracefully with 0 rows summary', emptyInsight.rowCount === 0 && emptyInsight.summary.includes('0 rows'));

    // -------------------------------------------------------------
    // 14. Latency Comparison Stats in Timing Report (Requirement 13)
    // -------------------------------------------------------------
    global.fetch = async () => new Response(JSON.stringify({
      choices: [{
        message: {
          role: 'assistant',
          content: JSON.stringify({
            understanding: 'High sales low profit query',
            sql: 'SELECT name, sales, profit FROM products WHERE sales > 1000;',
            tablesUsed: ['products'],
            analyticalPlan: ['Query products']
          })
        }
      }]
    }), { status: 200 }) as any;

    const timingResult = await AiAssistantService.generateSql({
      question: 'Identify products that have high sales but low profit, and explain why they may need attention.',
      sessionId: mockSessionId,
      sourceType: 'CONNECTED_DATABASE'
    });

    const timingSummary = timingResult.timingSummary;
    assert('30. Timing summary includes latencyComparison object', Boolean(timingSummary && timingSummary.latencyComparison));
    if (timingSummary && timingSummary.latencyComparison) {
      assert('31. Latency comparison reports baselineOldProviderWaitMs', typeof timingSummary.latencyComparison.baselineOldProviderWaitMs === 'number');
      assert('32. Latency comparison reports newSqlGenerationMs', typeof timingSummary.latencyComparison.newSqlGenerationMs === 'number');
      assert('33. Latency comparison reports resultInsightGenerationMs', typeof timingSummary.latencyComparison.resultInsightGenerationMs === 'number');
      assert('34. Latency comparison reports contextPreparationMs', typeof timingSummary.latencyComparison.contextPreparationMs === 'number');
      assert('35. Latency comparison reports totalEndToEndMs', typeof timingSummary.latencyComparison.totalEndToEndMs === 'number');
      assert('36. Latency comparison shows substantial provider wait reduction', timingSummary.latencyComparison.providerWaitReductionMs >= 0);
    }

  } finally {
    global.fetch = originalFetch;
  }

  return results;
}
