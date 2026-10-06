import { UnifiedDataLayer } from '../server/import/UnifiedDataLayer';
import { AiAssistantService } from '../server/ai/AiAssistantService';
import { ConnectionManager } from '../server/database/ConnectionManager';

export async function runAiImportedDatasetAnalysisTests() {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  const assertTest = (name: string, condition: boolean, errorMsg: string) => {
    if (condition) {
      results.push({ name, passed: true });
    } else {
      results.push({ name, passed: false, error: errorMsg });
    }
  };

  const testSessionId = 'test-session-imported-dataset-ai';
  const udl = UnifiedDataLayer.getInstance();

  // 1. Ensure test dataset with 310 rows and 14 columns exists
  const dataset = await udl.ensureTestCleaningDataset(testSessionId, 'DataPilot_AI_Cleaning_Test_Dataset');
  assertTest('1. DataPilot_AI_Cleaning_Test_Dataset is registered', Boolean(dataset), 'Dataset was not created');
  assertTest('1. Dataset has exactly 310 rows', dataset.rowCount === 310, `Expected 310 rows, got ${dataset.rowCount}`);
  assertTest('1. Dataset has exactly 14 columns', dataset.columns.length === 14, `Expected 14 columns, got ${dataset.columns.length}`);

  // 2. Ensure NO external database is connected for testSessionId
  const cm = ConnectionManager.getInstance();
  const existingAdapter = cm.getAdapter(testSessionId);
  if (existingAdapter && existingAdapter.isConnected()) {
    await cm.disconnect(testSessionId);
  }
  const isConnected = Boolean(cm.getAdapter(testSessionId)?.isConnected());
  assertTest('2. Confirmed NO external database is connected', !isConnected, 'Database was unexpectedly connected');

  // 3. User asks the exact deep analysis question on DataPilot_AI_Cleaning_Test_Dataset
  const deepAnalysisQuestion =
    'Analyze this dataset deeply. Identify missing values, duplicates, invalid numeric values, outliers, inconsistent text values, invalid dates, and recommend safe cleaning steps for each issue.';

  let response: any = null;
  let responseError: any = null;

  try {
    response = await AiAssistantService.generateSql({
      question: deepAnalysisQuestion,
      sessionId: testSessionId,
      selectedTable: { schema: 'imported', name: 'DataPilot_AI_Cleaning_Test_Dataset' },
      sourceType: 'IMPORTED_DATASET',
      datasetId: dataset.datasetId
    });
  } catch (err: any) {
    responseError = err;
  }

  assertTest('3. No database connection error thrown', responseError === null, `Unexpected error thrown: ${responseError?.message}`);
  assertTest('3. Response object returned successfully', Boolean(response), 'No response returned');
  assertTest('4. Intent is DATASET_ANALYSIS', response?.intent === 'DATASET_ANALYSIS', `Expected DATASET_ANALYSIS, got ${response?.intent}`);
  assertTest('4. Source type is IMPORTED_DATASET', response?.sourceType === 'IMPORTED_DATASET', `Expected IMPORTED_DATASET, got ${response?.sourceType}`);
  assertTest('5. Validation passed', response?.validationPassed === true, 'Validation did not pass');
  assertTest('5. SQL string is empty (NO forced SELECT generated)', response?.sql === '', `Expected empty SQL, got "${response?.sql}"`);
  assertTest('6. Contains understanding summary', Boolean(response?.understanding && response.understanding.includes('DataPilot_AI_Cleaning_Test_Dataset')), 'Missing dataset name in understanding');
  assertTest('7. Contains detailed markdown explanation', Boolean(response?.explanation && response.explanation.includes('Overview')), 'Missing analysis explanation');
  assertTest('8. Detected quality issues returned', Boolean(response?.qualityIssues && response.qualityIssues.length > 0), 'No quality issues returned');
  assertTest('9. Recommended safe cleaning steps returned', Boolean(response?.cleaningRecommendations && response.cleaningRecommendations.length > 0), 'No cleaning recommendations returned');

  // Check recommendation content
  const hasDeduplicate = response?.cleaningRecommendations?.some((r: any) =>
    r.category === 'duplicates' || r.proposedTransformation.toLowerCase().includes('duplicate')
  );
  assertTest('10. Contains duplicate rows recommendation', hasDeduplicate, 'Missing duplicate cleaning recommendation');

  const hasMissing = response?.cleaningRecommendations?.some((r: any) =>
    r.category === 'missing' || r.proposedTransformation.toLowerCase().includes('missing') || r.proposedTransformation.toLowerCase().includes('impute')
  );
  assertTest('10. Contains missing values recommendation', hasMissing, 'Missing null/missing cleaning recommendation');

  // 11. Test dataset analysis request when selectedTable is just the table name without schema
  let nameOnlyResponse: any = null;
  let nameOnlyError: any = null;
  try {
    nameOnlyResponse = await AiAssistantService.generateSql({
      question: 'Recommend cleaning steps for missing values and duplicates',
      sessionId: testSessionId,
      selectedTable: { schema: '', name: 'DataPilot_AI_Cleaning_Test_Dataset' }
    });
  } catch (err: any) {
    nameOnlyError = err;
  }
  assertTest('11. Name-only imported table does not require DB connection', nameOnlyError === null, `Error: ${nameOnlyError?.message}`);
  assertTest('11. Name-only request returns DATASET_ANALYSIS', nameOnlyResponse?.intent === 'DATASET_ANALYSIS', `Expected DATASET_ANALYSIS, got ${nameOnlyResponse?.intent}`);

  // 12. Test connected database mode: when DB IS connected, database question generates valid SQL
  const dbSessionId = 'test-session-connected-db-sql';
  const mockDbAdapter: any = {
    isConnected: () => true,
    getDialect: () => ({
      getDialectName: () => 'postgresql',
      formatExplain: (q: string) => `EXPLAIN ${q}`,
      qualifyTable: (s: string, t: string) => `"${s}"."${t}"`
    }),
    listTables: async () => [{ schema: 'public', name: 'customers', type: 'TABLE' }],
    getTableDetails: async () => ({
      schema: 'public',
      name: 'customers',
      type: 'TABLE',
      columns: [
        { name: 'id', dataType: 'integer', isNullable: false, isPrimaryKey: true, isForeignKey: false },
        { name: 'name', dataType: 'text', isNullable: true, isPrimaryKey: false, isForeignKey: false },
        { name: 'revenue', dataType: 'numeric', isNullable: true, isPrimaryKey: false, isForeignKey: false }
      ],
      outgoingRelationships: [],
      incomingRelationships: []
    }),
    executeReadOnlyQuery: async () => ({
      columns: [{ name: 'cnt', dataType: 'integer' }],
      rows: [{ cnt: 42 }],
      rowCount: 1,
      executionTimeMs: 1
    })
  };
  (cm as any).connections.set(dbSessionId, { adapter: mockDbAdapter, lastActive: Date.now() });

  let dbSqlResponse: any = null;
  let dbSqlError: any = null;
  try {
    dbSqlResponse = await AiAssistantService.generateSql({
      question: 'How many customers are there?',
      sessionId: dbSessionId,
      selectedTable: { schema: 'public', name: 'customers' },
      sourceType: 'CONNECTED_DATABASE'
    });
  } catch (err: any) {
    dbSqlError = err;
  }

  assertTest('12. Connected database generates SQL without error', dbSqlError === null, `Database query failed: ${dbSqlError?.message}`);
  assertTest('12. Connected database response has non-empty SQL', Boolean(dbSqlResponse?.sql && dbSqlResponse.sql.toLowerCase().includes('select')), 'SQL query missing in response');
  assertTest('12. Connected database validation passed', dbSqlResponse?.validationPassed === true, 'Database SQL validation failed');

  // Disconnect test db
  (cm as any).connections.delete(dbSessionId);

  // 13. Test database question when NO database is connected and NO dataset selected
  let noDbResponseError: any = null;
  try {
    await AiAssistantService.generateSql({
      question: 'SELECT * FROM users',
      sessionId: 'empty-session-with-no-db-or-dataset',
      sourceType: 'CONNECTED_DATABASE'
    });
  } catch (err: any) {
    noDbResponseError = err;
  }
  assertTest('13. Connected database mode with no DB connected throws clear connection error', Boolean(noDbResponseError && noDbResponseError.message.includes('Database is not connected')), 'Expected connection error when no DB');

  return results;
}
