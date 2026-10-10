import { UnifiedDataLayer } from '../server/import/UnifiedDataLayer';
import { DataQualityService } from '../server/services/DataQualityService';
import { DataCleaningService } from '../server/services/DataCleaningService';
import { AiCleaningService } from '../server/ai/AiCleaningService';
import { ColumnMetadata } from '../src/types/import';

export async function runDataCleaningQualityScoreConsistencyTests() {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  function record(name: string, condition: boolean, error?: string) {
    if (condition) {
      results.push({ name, passed: true });
      console.log(`  ✓ PASS: ${name}`);
    } else {
      results.push({ name, passed: false, error: error || 'Assertion failed' });
      console.error(`  ✗ FAIL: ${name} -> ${error || 'Assertion failed'}`);
    }
  }

  console.log('\n============================================================');
  console.log('TEST SUITE: DATA CLEANING QUALITY SCORE & RECOMMENDATIONS CONSISTENCY');
  console.log('============================================================\n');

  const sessionId = 'test_session_score_consistency';
  const uds = UnifiedDataLayer.getInstance();

  const columns: ColumnMetadata[] = [
    { name: 'customer_id', dataType: 'integer', isNullable: false, nullCount: 0, sampleValues: [101, 102] },
    { name: 'customer_name', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['Raj Verma', 'Alice Smith'] },
    { name: 'email', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['raj.verma@gmail', 'alice@example.com'] },
    { name: 'phone', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['+91 9876543210', '9876543210'] },
    { name: 'region', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['West', ' west', 'WEST'] },
    { name: 'payment_method', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['UPI', 'upi', 'Card', 'CARD'] },
    { name: 'order_date', dataType: 'date', isNullable: true, nullCount: 0, sampleValues: ['2026-01-05', '05/01/2026'] },
    { name: 'quantity', dataType: 'integer', isNullable: true, nullCount: 0, sampleValues: [1, -2, 5] },
    { name: 'unit_price', dataType: 'numeric', isNullable: true, nullCount: 0, sampleValues: [55000, 1200] },
    { name: 'total_amount', dataType: 'numeric', isNullable: true, nullCount: 0, sampleValues: [50000, -2400] },
    { name: 'discount_pct', dataType: 'numeric', isNullable: true, nullCount: 0, sampleValues: [10, 135] },
    { name: 'notes', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['N/A', 'unknown', '-'] }
  ];

  const goldenRows = [
    { customer_id: 101, customer_name: 'Raj Verma', email: 'raj.verma@gmail', phone: '+91 9876543210', region: 'West', payment_method: 'UPI', order_date: '2026-01-05', quantity: 1, unit_price: 55000, total_amount: 50000, discount_pct: 10, notes: 'Active customer' },
    { customer_id: 102, customer_name: 'Alice Smith', email: 'alice@example.com', phone: '9876543210', region: ' west', payment_method: 'upi', order_date: '05/01/2026', quantity: -2, unit_price: 1200, total_amount: -2400, discount_pct: 15, notes: 'N/A' },
    { customer_id: 103, customer_name: 'Bob Jones', email: 'bob.jones@example.com', phone: '98765-43210', region: 'WEST', payment_method: 'Card', order_date: 'Jan 06 2026', quantity: 2, unit_price: 2500, total_amount: 5000, discount_pct: 135, notes: 'unknown' },
    { customer_id: 104, customer_name: 'Charlie Brown', email: 'raj.verma@gmail', phone: '12345', region: 'Wst', payment_method: 'CARD', order_date: '2026-01-07', quantity: 1, unit_price: 999999, total_amount: 999999, discount_pct: 5, notes: '-' },
    { customer_id: 105, customer_name: 'Diana Prince', email: '', phone: null, region: 'North', payment_method: 'Cash', order_date: '2026-01-08', quantity: 3, unit_price: 100, total_amount: 300, discount_pct: 0, notes: 'Verified' },
    { customer_id: 105, customer_name: 'Diana Prince', email: '', phone: null, region: 'North', payment_method: 'Cash', order_date: '2026-01-08', quantity: 3, unit_price: 100, total_amount: 300, discount_pct: 0, notes: 'Verified' }
  ];

  try {
    const reg = await uds.registerDataset(sessionId, {
      sourceName: 'messy_customer_sales_data.csv',
      fileType: 'CSV',
      columns,
      rows: goldenRows
    });

    // 1. CANONICAL SCORE ON REGISTERED DATASET
    const dataset = uds.getDataset(sessionId, reg.datasetId);
    record('1.1 Dataset profile exists and has overallQualityScore',
      Boolean(dataset && dataset.profile && dataset.profile.overallQualityScore !== undefined)
    );

    const canonicalScore = dataset?.profile?.overallQualityScore;
    record('1.2 Canonical Health Score is low (17/100), NOT unrelated high score (98)',
      canonicalScore === 17,
      `Expected canonical score 17, got: ${canonicalScore}`
    );

    // 2. DATA CLEANING SERVICE GET SOURCE INFO
    const sourceInfo = await DataCleaningService.getSourceInfo(sessionId, reg.datasetId);
    record('2.1 DataCleaningService.getSourceInfo preserves canonical quality score',
      sourceInfo.profile?.overallQualityScore === 17,
      `Expected 17, got: ${sourceInfo.profile?.overallQualityScore}`
    );

    record('2.2 DataCleaningService.getSourceInfo contains rich semantic issues',
      Boolean(sourceInfo.profile?.issues && sourceInfo.profile.issues.length >= 10),
      `Issues count: ${sourceInfo.profile?.issues?.length}`
    );

    // 3. AI CLEANING SERVICE PLAN
    const cleaningPlan = await AiCleaningService.analyzeDataset(sessionId, reg.datasetId, []);
    record('3.1 AiCleaningService plan currentDqScore is canonical score 17 (NOT 98)',
      cleaningPlan.currentDqScore === 17,
      `Expected plan currentDqScore 17, got: ${cleaningPlan.currentDqScore}`
    );

    record('3.2 AiCleaningService plan generates multiple recommendations covering issues',
      cleaningPlan.recommendations.length >= 3,
      `Got ${cleaningPlan.recommendations.length} recommendations`
    );

    // 4. MAPPING OF KNOWN GOLDEN DATASET ISSUES
    const recTypes = cleaningPlan.recommendations.map(r => r.transformationType);
    record('4.1 Recommends REMOVE_DUPLICATES for duplicate records',
      recTypes.includes('REMOVE_DUPLICATES'),
      `Got types: ${recTypes.join(', ')}`
    );

    record('4.2 Recommends MAP_VALUES for categorical variations (UPI/upi, West/west/Wst)',
      recTypes.includes('MAP_VALUES'),
      `Got types: ${recTypes.join(', ')}`
    );

    record('4.3 Recommends STANDARDIZE_DATE for mixed date formats',
      recTypes.includes('STANDARDIZE_DATE'),
      `Got types: ${recTypes.join(', ')}`
    );

    record('4.4 Recommends TEXT_CLEAN or numeric clean for text/padding/tokens',
      recTypes.includes('TEXT_CLEAN') || recTypes.includes('NUMERIC_CLEAN'),
      `Got types: ${recTypes.join(', ')}`
    );

    // 5. PREVIEW PIPELINE PRESERVES CANONICAL SCORE
    const preview = await DataCleaningService.previewPipeline(sessionId, reg.datasetId, [
      {
        id: 'step_test_dup',
        type: 'REMOVE_DUPLICATES',
        description: 'Remove duplicates',
        params: { columns: [], keep: 'first' },
        enabled: true,
        createdAt: new Date().toISOString()
      }
    ]);

    record('5.1 Preview qualityBefore overallQualityScore matches canonical 17',
      preview.qualityBefore.overallQualityScore === 17,
      `Expected qualityBefore 17, got: ${preview.qualityBefore.overallQualityScore}`
    );

    record('5.2 Preview qualityAfter is enriched and score updates correctly',
      preview.qualityAfter.overallQualityScore !== undefined && preview.qualityAfter.healthScoreContributors !== undefined,
      `After score: ${preview.qualityAfter.overallQualityScore}`
    );

  } catch (err: any) {
    record('Data Cleaning Quality Score Consistency Test Execution', false, err.message);
  }

  return results;
}

runDataCleaningQualityScoreConsistencyTests().then(res => {
  const failed = res.filter(r => !r.passed);
  if (failed.length > 0) {
    process.exit(1);
  }
});
