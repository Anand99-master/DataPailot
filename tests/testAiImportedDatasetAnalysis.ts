import { UnifiedDataLayer } from '../server/import/UnifiedDataLayer';
import { AiAssistantService } from '../server/ai/AiAssistantService';
import { ConnectionManager } from '../server/database/ConnectionManager';
import { IntentClassificationService } from '../server/ai/IntentClassificationService';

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

  // ============================================================
  // GROUNDING & STATISTICAL INTEGRITY REGRESSION TESTS
  // ============================================================
  // 14. Missing-value summary strictly matches profiler and does not claim "Complete records"
  const explanation = response?.explanation || '';
  const claimsCompleteRecordsWhenMissingExist = explanation.includes('Missing Values**: ✅ Complete records');
  assertTest(
    '14. Summary does NOT claim "Complete records" when missing values exist',
    !claimsCompleteRecordsWhenMissingExist,
    'Explanation falsely claimed "Complete records" despite missing values'
  );
  assertTest(
    '14. Summary accurately reports missing values count',
    explanation.includes('missing values detected') || explanation.includes('missing/null entries'),
    'Explanation failed to report missing value count'
  );

  // 15. Duplicate count in summary matches exact profiler count (10 duplicate rows)
  assertTest(
    '15. Duplicate count in explanation matches profiler count (10 duplicate rows)',
    explanation.includes('10 duplicate rows'),
    'Explanation failed to report exact 10 duplicate rows'
  );

  // 16. Numeric outliers are surfaced in summary and recommendations
  const hasOutlierRec = response?.cleaningRecommendations?.some((r: any) =>
    r.category === 'outliers' || r.transformationType === 'HANDLE_OUTLIERS' || r.proposedTransformation.toLowerCase().includes('outlier')
  );
  assertTest(
    '16. Outlier cleaning recommendation is returned',
    hasOutlierRec,
    'Outlier recommendation was omitted'
  );
  assertTest(
    '16. Numeric outliers are surfaced in profile summary',
    explanation.includes('outliers') || explanation.includes('IQR'),
    'Numeric outliers were not mentioned in profile summary'
  );

  // 17. Rejection of invented sample dates (e.g. fake "2024-01-15", "2024-02-28", "2024-03-10")
  const allSampleValues: string[] = [];
  (response?.cleaningRecommendations || []).forEach((r: any) => {
    if (Array.isArray(r.sampleBefore)) allSampleValues.push(...r.sampleBefore.map(String));
    if (Array.isArray(r.sampleAfter)) allSampleValues.push(...r.sampleAfter.map(String));
  });
  const containsInvented2024Dates = allSampleValues.some(v => v.includes('2024-01-15') || v.includes('2024-02-28') || v.includes('2024-03-10'));
  assertTest(
    '17. Invented sample dates ("2024-01-15", etc.) are strictly omitted/rejected',
    !containsInvented2024Dates,
    'Invented 2024 sample dates were found in cleaning recommendations'
  );

  // 18. Consistency between summary and recommendations
  const recMissingCols = (response?.cleaningRecommendations || [])
    .filter((r: any) => r.category === 'missing' && r.column)
    .map((r: any) => r.column);
  assertTest(
    '18. Summary and recommendations are consistent (missing columns match)',
    recMissingCols.length > 0 && recMissingCols.some((col: string) => explanation.includes(col)),
    'Missing columns in recommendations do not match explanation summary'
  );

  // 19. Wording check: "zero values in discount_pct" does not contain "zero quantity"
  const discountZeroQuantityCheck = explanation.includes('zero quantity values in `discount_pct`') ||
                                    explanation.includes('zero quantity values in `discount');
  assertTest(
    '19. Zero anomaly wording for discount_pct does NOT include "quantity"',
    !discountZeroQuantityCheck,
    'Found incorrect "zero quantity values in discount" wording in summary'
  );

  // 20. Negative value / domain violation detection in recommendations
  const hasNegativeRec = response?.cleaningRecommendations?.some((r: any) =>
    r.problem.toLowerCase().includes('negative') || r.proposedTransformation.toLowerCase().includes('negative')
  );
  assertTest(
    '20. Negative domain values produce grounded recommendations',
    hasNegativeRec,
    'Missing negative value cleaning recommendation'
  );

  // 21. Text / date / format cleaning recommendation provided
  const hasTypeOrCleanRec = response?.cleaningRecommendations?.some((r: any) =>
    r.category === 'text' || r.category === 'dates' || r.category === 'types' ||
    r.transformationType === 'STANDARDIZE_DATE' || r.transformationType === 'TEXT_CLEAN' || r.transformationType === 'CONVERT_TYPE'
  );
  assertTest(
    '21. Text / date format inconsistency produces cleaning recommendation',
    hasTypeOrCleanRec,
    'Missing date/text/type clean recommendation'
  );

  // 22. Recommendation affected row counts strictly match profiler data
  const invalidAffectedCounts = (response?.cleaningRecommendations || []).filter((r: any) =>
    typeof r.estimatedRowsAffected !== 'number' || r.estimatedRowsAffected < 0
  );
  assertTest(
    '22. All recommendation estimatedRowsAffected are valid non-negative counts',
    invalidAffectedCounts.length === 0,
    'Found invalid or undefined estimatedRowsAffected'
  );

  // 23. Statistical IQR boundaries are clearly labeled in sampleAfter
  const outlierRec = response?.cleaningRecommendations?.find((r: any) =>
    r.category === 'outliers' || r.transformationType === 'HANDLE_OUTLIERS'
  );
  assertTest(
    '23. Statistical IQR outlier sampleAfter is clearly labeled as calculated boundary',
    Boolean(outlierRec && Array.isArray(outlierRec.sampleAfter) && outlierRec.sampleAfter[0]?.toString().includes('Calculated boundary')),
    'Outlier sampleAfter missing "Calculated boundary" label'
  );

  // 24. Dedicated Domain Anomaly & Numeric Data-Type Grounding Matrix
  const domainTestSessionId = 'test-session-domain-anomalies';
  const domainDataset = await udl.registerDataset(domainTestSessionId, {
    sourceName: 'Retail_Domain_Anomaly_Test_Dataset',
    columns: [
      { name: 'id', dataType: 'integer', isNullable: false, nullCount: 0, sampleValues: [1, 2, 3] },
      { name: 'quantity', dataType: 'integer', isNullable: false, nullCount: 0, sampleValues: [-5, 0, 10, 25] },
      { name: 'unit_price', dataType: 'numeric', isNullable: false, nullCount: 0, sampleValues: [-10.5, 99.99, 450000] },
      { name: 'discount_pct', dataType: 'numeric', isNullable: false, nullCount: 0, sampleValues: [-5, 0, 15, 135] }
    ],
    rows: [
      { id: 1, quantity: -5, unit_price: -10.5, discount_pct: -5 },
      { id: 2, quantity: 0, unit_price: 99.99, discount_pct: 0 },
      { id: 3, quantity: 10, unit_price: 'N/A', discount_pct: 15 },
      { id: 4, quantity: 25, unit_price: 450000, discount_pct: 135 }
    ],
    fileType: 'CSV'
  });

  const domainResponse = await AiAssistantService.generateSql({
    question: 'Analyze domain anomalies, outliers, negative values, and zero quantities in this dataset',
    sessionId: domainTestSessionId,
    selectedTable: { schema: 'imported', name: 'Retail_Domain_Anomaly_Test_Dataset' },
    sourceType: 'IMPORTED_DATASET',
    datasetId: domainDataset.datasetId
  });

  const domainExplanation = domainResponse.explanation || '';
  const domainRecs = domainResponse.cleaningRecommendations || [];

  // Wording check: discount_pct zero values does NOT include "quantity"
  assertTest(
    '24. Domain dataset: "discount_pct" zero values does NOT include "quantity"',
    !domainExplanation.includes('zero quantity values in `discount_pct`') &&
    !domainExplanation.includes('zero quantity values in `discount'),
    'Falsely claimed zero quantity in discount_pct'
  );

  // Negative quantity recommendation
  const hasNegQtyRec = domainRecs.some((r: any) =>
    r.column === 'quantity' && r.problem.toLowerCase().includes('negative')
  );
  assertTest('24. Domain dataset: negative quantity produces grounded recommendation', hasNegQtyRec, 'Missing negative quantity recommendation');

  // Zero quantity domain recommendation
  const hasZeroQtyRec = domainRecs.some((r: any) =>
    r.column === 'quantity' && r.problem.toLowerCase().includes('zero quantity')
  );
  assertTest('24. Domain dataset: zero quantity produces domain warning recommendation', hasZeroQtyRec, 'Missing zero quantity recommendation');

  // Negative price recommendation
  const hasNegPriceRec = domainRecs.some((r: any) =>
    r.column === 'unit_price' && r.problem.toLowerCase().includes('negative')
  );
  assertTest('24. Domain dataset: negative unit_price produces grounded recommendation', hasNegPriceRec, 'Missing negative price recommendation');

  // Invalid discount range recommendation
  const hasDiscountRangeRec = domainRecs.some((r: any) =>
    r.column === 'discount_pct' && (r.problem.toLowerCase().includes('discount') || r.problem.toLowerCase().includes('0–100') || r.problem.toLowerCase().includes('percentage range'))
  );
  assertTest('24. Domain dataset: discount_pct range violation produces recommendation', hasDiscountRangeRec, 'Missing discount range recommendation');

  // Non-numeric representation in unit_price recommendation
  const hasNonNumericRec = domainRecs.some((r: any) =>
    r.column === 'unit_price' && (r.category === 'types' || r.transformationType === 'NUMERIC_CLEAN' || r.problem.toLowerCase().includes('non-numeric'))
  );
  assertTest('24. Domain dataset: non-numeric token ("N/A") in unit_price produces recommendation', hasNonNumericRec, 'Missing non-numeric token recommendation');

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

  // 12. Test connected database mode: when DB IS connected, database question classifies as DATA_QUERY
  const dbSessionId = 'test-session-connected-db-sql';
  const mockDbAdapter: any = {
    type: 'postgresql',
    isConnected: () => true,
    getTables: async () => [{ schema: 'public', name: 'customers', type: 'TABLE' }],
    getRelationships: async () => [],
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

  const classification = IntentClassificationService.classify('How many customers are there?');
  assertTest('12. Connected database question classifies as DATA_QUERY', classification.intent === 'DATA_QUERY', `Expected DATA_QUERY, got: ${classification.intent}`);
  assertTest('12. Connected database adapter is registered and connected', Boolean(cm.getAdapter(dbSessionId)?.isConnected()), 'Database adapter was not connected');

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

if (process.argv[1]?.endsWith('testAiImportedDatasetAnalysis.ts')) {
  runAiImportedDatasetAnalysisTests().then(results => {
    let passed = 0;
    for (const r of results) {
      if (r.passed) {
        passed++;
        console.log(`  ✓ PASS: ${r.name}`);
      } else {
        console.error(`  ✗ FAIL: ${r.name} -> ${r.error}`);
      }
    }
    console.log(`\nResults: ${passed}/${results.length} passed.`);
    process.exit(passed === results.length ? 0 : 1);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
