import { AiProviderService } from '../server/ai/AiProviderService';
import { AiAssistantService } from '../server/ai/AiAssistantService';
import { OpenAICompatibleProvider } from '../server/ai/providers/OpenAICompatibleProvider';
import { SchemaContextService } from '../server/ai/SchemaContextService';
import { SchemaValidator } from '../server/ai/SchemaValidator';
import { QuerySafetyValidator } from '../server/database/QuerySafetyValidator';
import { ConnectionManager } from '../server/database/ConnectionManager';
import {
  DatabaseAdapter,
  DiscoveredTable,
  TableDetailsResult,
  DatabaseRelationship,
  ConnectionTestResult,
  QueryResultData,
  DatabaseMetadata,
  ColumnMetadata,
  PrimaryKeyInfo,
  ForeignKeyInfo,
  IndexInfo
} from '../server/database/DatabaseAdapter';

/**
 * Mock PostgreSQL Database Adapter for deterministic unit testing
 */
class MockPostgreSqlAdapter implements DatabaseAdapter {
  public readonly type = 'postgresql';
  public connected = true;

  public isConnected(): boolean {
    return this.connected;
  }

  public async testConnection(): Promise<ConnectionTestResult> {
    return {
      success: true,
      databaseType: 'postgresql',
      databaseName: 'datapilot_demo',
      serverVersion: 'PostgreSQL 16.0',
      latencyMs: 5
    };
  }

  public async connect(): Promise<void> {
    this.connected = true;
  }

  public async disconnect(): Promise<void> {
    this.connected = false;
  }

  public getDatabaseType(): string {
    return 'postgresql';
  }

  public getCapabilities(): any {
    return {
      supportsSchemas: true,
      supportsJson: true,
      supportsTransactions: true,
      supportsExplain: true
    };
  }

  public getDialect(): any {
    return { name: 'postgresql' };
  }

  public async getDatabaseMetadata(): Promise<DatabaseMetadata> {
    return { database: 'datapilot_demo', version: 'PostgreSQL 16.0', system: 'PostgreSQL' };
  }

  public async listSchemas(): Promise<string[]> {
    return ['public'];
  }

  public async listTables(): Promise<DiscoveredTable[]> {
    return this.getTables();
  }

  public async getTables(): Promise<DiscoveredTable[]> {
    return [
      { schema: 'public', name: 'customers', type: 'BASE TABLE', approximateRowCount: 1500 },
      { schema: 'public', name: 'orders', type: 'BASE TABLE', approximateRowCount: 8200 },
      { schema: 'public', name: 'order_items', type: 'BASE TABLE', approximateRowCount: 24000 },
      { schema: 'public', name: 'products', type: 'BASE TABLE', approximateRowCount: 450 }
    ];
  }

  public async getTableDetails(schema: string, tableName: string): Promise<TableDetailsResult> {
    if (tableName === 'customers') {
      return {
        schema: 'public',
        name: 'customers',
        type: 'BASE TABLE',
        columnCount: 5,
        approximateRowCount: 1500,
        columns: [
          { name: 'customer_id', dataType: 'integer', isNullable: false, isPrimaryKey: true, isForeignKey: false },
          { name: 'first_name', dataType: 'varchar', isNullable: false, isPrimaryKey: false, isForeignKey: false },
          { name: 'last_name', dataType: 'varchar', isNullable: false, isPrimaryKey: false, isForeignKey: false },
          { name: 'email', dataType: 'varchar', isNullable: false, isPrimaryKey: false, isForeignKey: false },
          { name: 'created_at', dataType: 'timestamp', isNullable: false, isPrimaryKey: false, isForeignKey: false }
        ],
        outgoingRelationships: [],
        incomingRelationships: []
      };
    }
    if (tableName === 'orders') {
      const rel: DatabaseRelationship = {
        constraintName: 'fk_orders_customer',
        sourceSchema: 'public',
        sourceTable: 'orders',
        sourceColumn: 'customer_id',
        targetSchema: 'public',
        targetTable: 'customers',
        targetColumn: 'customer_id'
      };
      return {
        schema: 'public',
        name: 'orders',
        type: 'BASE TABLE',
        columnCount: 5,
        approximateRowCount: 8200,
        columns: [
          { name: 'order_id', dataType: 'integer', isNullable: false, isPrimaryKey: true, isForeignKey: false },
          { name: 'customer_id', dataType: 'integer', isNullable: false, isPrimaryKey: false, isForeignKey: true },
          { name: 'order_date', dataType: 'timestamp', isNullable: false, isPrimaryKey: false, isForeignKey: false },
          { name: 'total_amount', dataType: 'numeric', isNullable: false, isPrimaryKey: false, isForeignKey: false },
          { name: 'status', dataType: 'varchar', isNullable: false, isPrimaryKey: false, isForeignKey: false }
        ],
        outgoingRelationships: [rel],
        incomingRelationships: []
      };
    }
    return {
      schema,
      name: tableName,
      type: 'BASE TABLE',
      columnCount: 1,
      columns: [
        { name: 'id', dataType: 'integer', isNullable: false, isPrimaryKey: true, isForeignKey: false }
      ],
      outgoingRelationships: [],
      incomingRelationships: []
    };
  }

  public async getRelationships(): Promise<DatabaseRelationship[]> {
    return [
      {
        constraintName: 'fk_orders_customer',
        sourceSchema: 'public',
        sourceTable: 'orders',
        sourceColumn: 'customer_id',
        targetSchema: 'public',
        targetTable: 'customers',
        targetColumn: 'customer_id'
      }
    ];
  }

  public async getTableColumns(schema: string, table: string): Promise<ColumnMetadata[]> {
    const details = await this.getTableDetails(schema, table);
    return details.columns.map(c => ({
      name: c.name,
      dataType: c.dataType,
      isNullable: c.isNullable,
      defaultValue: c.defaultValue
    }));
  }

  public async getPrimaryKeys(schema: string, table: string): Promise<PrimaryKeyInfo[]> {
    const details = await this.getTableDetails(schema, table);
    return details.columns.filter(c => c.isPrimaryKey).map(c => ({
      columnName: c.name,
      constraintName: `pk_${table}`
    }));
  }

  public async getForeignKeys(schema: string, table: string): Promise<ForeignKeyInfo[]> {
    const details = await this.getTableDetails(schema, table);
    return details.outgoingRelationships.map(r => ({
      sourceColumn: r.sourceColumn,
      targetSchema: r.targetSchema,
      targetTable: r.targetTable,
      targetColumn: r.targetColumn,
      constraintName: r.constraintName
    }));
  }

  public async getIndexes(): Promise<IndexInfo[]> {
    return [];
  }

  public async executeReadOnlyQuery(): Promise<QueryResultData> {
    return {
      columns: [{ name: 'result', dataType: 'text' }],
      rows: [{ result: 'ok' }],
      rowCount: 1,
      executionTimeMs: 2
    };
  }

  public async cancelQuery(): Promise<boolean> {
    return true;
  }

  public async explainQuery(): Promise<QueryResultData> {
    return {
      columns: [{ name: 'QUERY PLAN', dataType: 'text' }],
      rows: [{ 'QUERY PLAN': 'Seq Scan on customers' }],
      rowCount: 1,
      executionTimeMs: 1
    };
  }
}

export async function runConnectedDatabaseAiSqlGenerationTests() {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  const assertTest = (name: string, condition: boolean, errorMsg: string) => {
    if (condition) {
      results.push({ name, passed: true });
    } else {
      results.push({ name, passed: false, error: errorMsg });
    }
  };

  const sessionId = 'test_session_postgres_ai_' + Date.now();
  const mockPgAdapter = new MockPostgreSqlAdapter();
  (ConnectionManager.getInstance() as any).connections.set(sessionId, {
    adapter: mockPgAdapter,
    info: {
      id: 'conn_test_pg',
      type: 'postgresql',
      host: 'localhost',
      port: 5432,
      database: 'datapilot_demo',
      username: 'postgres',
      ssl: false,
      isConnected: true
    },
    lastActive: Date.now()
  });

  // 1. Schema Context Retrieval for PostgreSQL
  const schemaContext = await SchemaContextService.buildContext(mockPgAdapter, 'Show total sales by month');
  assertTest('1. PostgreSQL schema context identifies postgresql dialect', schemaContext.databaseType === 'postgresql', `Expected postgresql, got ${schemaContext.databaseType}`);
  assertTest('1. Schema includes customers and orders tables', schemaContext.tables.some(t => t.tableName === 'customers') && schemaContext.tables.some(t => t.tableName === 'orders'), 'Missing expected tables in schema');
  assertTest('1. Formatted prompt contains verified PostgreSQL schema', schemaContext.formattedPromptContext.includes('DIALECT: postgresql') && schemaContext.formattedPromptContext.includes('orders'), 'Prompt context missing dialect or tables');

  // 2. OpenRouter Provider Defensive Parsing with Reasoning Models (Nemotron 3 Ultra)
  const openrouterProvider = new OpenAICompatibleProvider({
    id: 'openrouter',
    name: 'OpenRouter',
    requiresApiKey: true,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'nvidia/nemotron-3-ultra-550b-a55b:free'
  });

  // Mock global fetch for testing response parsing cases
  const originalFetch = global.fetch;

  try {
    // Case A: Nemotron reasoning extraction when content is empty and JSON is in reasoning
    const reasoningPayload = {
      choices: [
        {
          message: {
            role: 'assistant',
            content: '',
            reasoning: 'To calculate total sales by month in PostgreSQL, we group by date_trunc and sum total_amount.\n```json\n{\n  "understanding": "Monthly total sales calculation",\n  "sql": "SELECT date_trunc(\'month\', order_date) AS month, SUM(total_amount) AS total_sales FROM \\"public\\".\\"orders\\" GROUP BY 1 ORDER BY 1;",\n  "tablesUsed": ["public.orders"],\n  "explanation": "Aggregates orders by month using PostgreSQL date_trunc."\n}\n```'
          }
        }
      ]
    };

    global.fetch = async () => new Response(JSON.stringify(reasoningPayload), { status: 200, headers: { 'Content-Type': 'application/json' } }) as any;

    const reasoningRes = await openrouterProvider.generateText(
      { providerId: 'openrouter', model: 'nvidia/nemotron-3-ultra-550b-a55b:free', apiKey: 'test-key' },
      { contents: 'Show total sales by month', responseMimeType: 'application/json' }
    );

    assertTest('2. Reasoning output is extracted when message.content is empty', reasoningRes.text.includes('SELECT date_trunc'), `Expected extracted SQL, got: ${reasoningRes.text}`);
    const parsedFromReasoning = JSON.parse(reasoningRes.text);
    assertTest('2. Extracted JSON from reasoning parses valid SQL', Boolean(parsedFromReasoning.sql), 'Failed parsing SQL from reasoning block');

    // Case B: OpenRouter 400 rejection mapping
    global.fetch = async () => new Response(JSON.stringify({
      error: { message: 'Provider rejected parameter: response_format is not supported by model nvidia/nemotron-3-ultra-550b-a55b:free', code: 400 }
    }), { status: 400, headers: { 'Content-Type': 'application/json' } }) as any;

    let error400Msg = '';
    try {
      await openrouterProvider.generateText(
        { providerId: 'openrouter', model: 'nvidia/nemotron-3-ultra-550b-a55b:free', apiKey: 'test-key' },
        { contents: 'Show total sales by month' }
      );
    } catch (err: any) {
      error400Msg = err.message;
    }

    assertTest('3. OpenRouter 400 error returns clear sanitized message', error400Msg.includes('OpenRouter rejected the request') || error400Msg.includes('HTTP 400'), `Expected 400 error message, got: ${error400Msg}`);

    // Case C: OpenRouter 401 Authentication failure
    global.fetch = async () => new Response(JSON.stringify({ error: { message: 'User key invalid' } }), { status: 401 }) as any;

    let error401Msg = '';
    try {
      await openrouterProvider.generateText(
        { providerId: 'openrouter', model: 'nvidia/nemotron-3-ultra-550b-a55b:free', apiKey: 'bad-key' },
        { contents: 'SELECT 1' }
      );
    } catch (err: any) {
      error401Msg = err.message;
    }

    assertTest('4. OpenRouter 401 returns actionable authentication error', error401Msg.includes('Authentication failed') && error401Msg.includes('API key'), `Expected auth error, got: ${error401Msg}`);

    // Case D: OpenRouter 429 Rate limit
    global.fetch = async () => new Response(JSON.stringify({ error: { message: 'Rate limit reached' } }), { status: 429 }) as any;

    let error429Msg = '';
    try {
      await openrouterProvider.generateText(
        { providerId: 'openrouter', model: 'nvidia/nemotron-3-ultra-550b-a55b:free', apiKey: 'test-key' },
        { contents: 'SELECT 1' }
      );
    } catch (err: any) {
      error429Msg = err.message;
    }

    assertTest('5. OpenRouter 429 returns rate limit notification', error429Msg.includes('Rate limit or quota exceeded'), `Expected rate limit error, got: ${error429Msg}`);

    // Case E: Empty response content returns clean user-safe error
    global.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: '' } }] }), { status: 200 }) as any;

    let emptyErrorMsg = '';
    try {
      await openrouterProvider.generateText(
        { providerId: 'openrouter', model: 'nvidia/nemotron-3-ultra-550b-a55b:free', apiKey: 'test-key' },
        { contents: 'SELECT 1' }
      );
    } catch (err: any) {
      emptyErrorMsg = err.message;
    }

    assertTest('6. Empty AI content returns user-safe check settings message', emptyErrorMsg.includes('OpenRouter rejected the request or returned no content'), `Expected clear setting message, got: ${emptyErrorMsg}`);

    // Case F: Multi-part content blocks (Anthropic/Claude format on OpenRouter)
    global.fetch = async () => new Response(JSON.stringify({
      choices: [
        {
          message: {
            role: 'assistant',
            content: [
              { type: 'text', text: '{\n  "understanding": "Top customers",\n  "sql": "SELECT customer_id, SUM(total_amount) FROM \\"public\\".\\"orders\\" GROUP BY customer_id ORDER BY 2 DESC LIMIT 10;",\n  "tablesUsed": ["public.orders"]\n}' }
            ]
          }
        }
      ]
    }), { status: 200 }) as any;

    const multiPartRes = await openrouterProvider.generateText(
      { providerId: 'openrouter', model: 'anthropic/claude-3.5-sonnet', apiKey: 'test-key' },
      { contents: 'Top 10 customers by revenue' }
    );

    assertTest('7. Multi-part content array parsed successfully', multiPartRes.text.includes('SELECT customer_id'), `Expected parsed SQL, got: ${multiPartRes.text}`);

    // Case G: Successful end-to-end generateSql with PostgreSQL schema
    const pgSqlResponse = {
      choices: [
        {
          message: {
            role: 'assistant',
            content: JSON.stringify({
              understanding: 'Total sales aggregated by calendar month for connected PostgreSQL database',
              sql: 'SELECT date_trunc(\'month\', "order_date") AS month, SUM("total_amount") AS total_sales FROM "public"."orders" GROUP BY 1 ORDER BY 1;',
              tablesUsed: ['public.orders'],
              explanation: 'Uses PostgreSQL date_trunc and SUM aggregation on verified orders table.',
              assumptions: [],
              warnings: [],
              clarificationNeeded: false
            })
          }
        }
      ]
    };

    global.fetch = async () => new Response(JSON.stringify(pgSqlResponse), { status: 200 }) as any;

    // Configure OpenRouter as active provider with test key
    AiProviderService.saveConfig({
      providerId: 'openrouter',
      model: 'nvidia/nemotron-3-ultra-550b-a55b:free',
      apiKey: 'test-openrouter-key-123'
    });

    const aiSqlResult = await AiAssistantService.generateSql({
      question: 'Show total sales by month',
      sessionId,
      sourceType: 'CONNECTED_DATABASE'
    });

    assertTest('8. Connected PostgreSQL AI SQL generation succeeds', aiSqlResult.validationPassed === true && Boolean(aiSqlResult.sql), 'AI SQL generation failed validation');
    assertTest('8. Generated query contains PostgreSQL date_trunc', aiSqlResult.sql.includes('date_trunc'), `Expected PostgreSQL date_trunc, got: ${aiSqlResult.sql}`);
    assertTest('8. Safety check confirms read-only SQL', QuerySafetyValidator.validate(aiSqlResult.sql).isValid === true, 'Safety validator rejected query');

    // Case H: Top 10 customers by revenue query
    const topCustomersResponse = {
      choices: [
        {
          message: {
            role: 'assistant',
            content: JSON.stringify({
              understanding: 'Top 10 customers ranked by total order revenue in PostgreSQL',
              sql: 'SELECT c.customer_id, c.first_name, c.last_name, SUM(o.total_amount) AS revenue FROM "public"."customers" c JOIN "public"."orders" o ON c.customer_id = o.customer_id GROUP BY c.customer_id, c.first_name, c.last_name ORDER BY revenue DESC LIMIT 10;',
              tablesUsed: ['public.customers', 'public.orders'],
              explanation: 'Joins customers and orders on primary/foreign key to aggregate revenue.',
              assumptions: [],
              warnings: []
            })
          }
        }
      ]
    };

    global.fetch = async () => new Response(JSON.stringify(topCustomersResponse), { status: 200 }) as any;

    const topCustomersResult = await AiAssistantService.generateSql({
      question: 'Who are the top 10 customers by revenue?',
      sessionId,
      sourceType: 'CONNECTED_DATABASE'
    });

    assertTest('9. Top 10 customers query generates valid joined SQL', topCustomersResult.validationPassed === true && topCustomersResult.sql.includes('JOIN'), `Expected joined query, got: ${topCustomersResult.sql}`);
    assertTest('9. Tables used matches verified schema', topCustomersResult.tablesUsed.includes('public.customers') && topCustomersResult.tablesUsed.includes('public.orders'), 'tablesUsed missing expected tables');

    // Case I: Read-only safety rejection of destructive queries
    const destructiveResponse = {
      choices: [
        {
          message: {
            role: 'assistant',
            content: JSON.stringify({
              understanding: 'Delete customer',
              sql: 'DELETE FROM "public"."customers" WHERE customer_id = 1;',
              tablesUsed: ['public.customers']
            })
          }
        }
      ]
    };

    global.fetch = async () => new Response(JSON.stringify(destructiveResponse), { status: 200 }) as any;

    const destructiveResult = await AiAssistantService.generateSql({
      question: 'Delete customer 1',
      sessionId,
      sourceType: 'CONNECTED_DATABASE'
    });

    assertTest('10. Destructive DELETE SQL is rejected by safety validation', destructiveResult.validationPassed === false, 'Safety validator failed to reject DELETE');

    // Case J: Schema hallucination rejection (non-existent table)
    const hallucinationResponse = {
      choices: [
        {
          message: {
            role: 'assistant',
            content: JSON.stringify({
              understanding: 'Query imaginary table',
              sql: 'SELECT * FROM "public"."non_existent_table_99" LIMIT 10;',
              tablesUsed: ['public.non_existent_table_99']
            })
          }
        }
      ]
    };

    global.fetch = async () => new Response(JSON.stringify(hallucinationResponse), { status: 200 }) as any;

    const hallucinationResult = await AiAssistantService.generateSql({
      question: 'Show data from imaginary table',
      sessionId,
      sourceType: 'CONNECTED_DATABASE'
    });

    assertTest('11. Hallucinated table is rejected by SchemaValidator', hallucinationResult.validationPassed === false, 'Schema validator failed to reject hallucinated table');

    // Case K: Empty schema in database handling
    class EmptyDbAdapter extends MockPostgreSqlAdapter {
      public override async getTables(): Promise<DiscoveredTable[]> {
        return [];
      }
    }
    const emptySessionId = 'empty_db_' + Date.now();
    (ConnectionManager.getInstance() as any).connections.set(emptySessionId, {
      adapter: new EmptyDbAdapter(),
      info: { id: 'conn_empty', type: 'postgresql', isConnected: true },
      lastActive: Date.now()
    });

    const emptyDbResult = await AiAssistantService.generateSql({
      question: 'Show all users',
      sessionId: emptySessionId,
      sourceType: 'CONNECTED_DATABASE'
    });

    assertTest('12. Empty schema returns graceful message without calling AI', emptyDbResult.validationPassed === false && emptyDbResult.explanation.includes('No tables were found'), `Expected no tables explanation, got: ${emptyDbResult.explanation}`);

  } finally {
    global.fetch = originalFetch;
    // Restore default Gemini config
    AiProviderService.saveConfig({
      providerId: 'gemini',
      model: 'gemini-3.8-flash'
    });
  }

  return results;
}
