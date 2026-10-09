import { DataQualityService } from '../server/services/DataQualityService';
import { UnifiedDataLayer } from '../server/import/UnifiedDataLayer';
import { ColumnMetadata, DataProfile } from '../src/types/import';

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

export async function runAiQualityRecommendationsUiTests(): Promise<TestResult[]> {
  const results: TestResult[] = [];

  function record(name: string, condition: boolean, message?: string) {
    if (condition) {
      results.push({ name, passed: true });
    } else {
      results.push({ name, passed: false, error: message || 'Assertion failed' });
    }
  }

  const sessionId = 'test_ai_quality_recs_session';
  const uds = UnifiedDataLayer.getInstance();

  // Test dataset with cross-column arithmetic discrepancy, email syntax, phone formatting, category variants
  const columns: ColumnMetadata[] = [
    { name: 'customer_id', dataType: 'integer', isNullable: false, nullCount: 0, sampleValues: [101, 102] },
    { name: 'email', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['raj.verma@gmail', 'valid@corp.com'] },
    { name: 'phone', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['+91 9876543210', '98765-43210'] },
    { name: 'payment_method', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['UPI', 'upi'] },
    { name: 'quantity', dataType: 'integer', isNullable: true, nullCount: 0, sampleValues: [10, 2] },
    { name: 'unit_price', dataType: 'numeric', isNullable: true, nullCount: 0, sampleValues: [4, 50] },
    { name: 'total_amount', dataType: 'numeric', isNullable: true, nullCount: 0, sampleValues: [50, 100] } // 10 * 4 = 40 != 50
  ];

  const rows = [
    {
      customer_id: 101,
      email: 'raj.verma@gmail', // Malformed email (missing TLD)
      phone: '+91 9876543210',
      payment_method: 'UPI',
      quantity: 10,
      unit_price: 4,
      total_amount: 50 // Discrepancy: 10 * 4 = 40 != 50
    },
    {
      customer_id: 102,
      email: 'valid@corp.com',
      phone: '98765-43210', // Hyphenated phone
      payment_method: 'upi', // Lowercase category variant
      quantity: 2,
      unit_price: 50,
      total_amount: 100 // Matches: 2 * 50 = 100
    }
  ];

  await uds.registerDataset(sessionId, {
    sourceName: 'sales_orders_recs_test',
    fileType: 'CSV',
    columns: columns as any,
    rows
  });

  const profile: DataProfile = await DataQualityService.profile(
    sessionId,
    'imported',
    'sales_orders_recs_test',
    true
  );

  // 1. RECOMMENDATION CARD DATA CONTRACT
  record('1.1 Profile produces issues for recommendation cards', !!profile.issues && profile.issues.length > 0);
  
  const emailIssue = profile.issues?.find(i => i.column === 'email' || i.issueType === 'EMAIL_SYNTAX');
  record('1.2 Email recommendation has Critical severity', emailIssue?.severity === 'Critical');
  record('1.3 Email recommendation has explainable whyItMatters', typeof emailIssue?.whyItMatters === 'string' && emailIssue.whyItMatters.length > 0);
  record('1.4 Email recommendation provides recommendedAction', typeof emailIssue?.recommendedAction === 'string' && emailIssue.recommendedAction.length > 0);
  record('1.5 Email recommendation has confidence metric', typeof emailIssue?.confidence === 'number' && emailIssue.confidence > 0.8);
  record('1.6 Email recommendation contains masked samples (no unmasked leak)', !!emailIssue?.maskedSampleValues && emailIssue.maskedSampleValues.every(s => s.includes('***')));

  // 2. PHONE VALIDATION RECOMMENDATION
  const phoneIssue = profile.issues?.find(i => i.column === 'phone');
  record('2.1 Phone recommendation treats field as contact text', !!phoneIssue && (phoneIssue.issueType?.includes('PHONE') || phoneIssue.issue.toLowerCase().includes('phone')));
  record('2.2 Phone recommendation recommends text standardization', !!phoneIssue?.recommendedAction && phoneIssue.recommendedAction.toLowerCase().includes('text'));

  // 3. BUSINESS RULE RECOMMENDATION & EXPLICIT EVIDENCE
  const bizRule = profile.businessRules?.find(b => b.ruleType === 'arithmetic' || b.columns.includes('total_amount'));
  record('3.1 Multi-column business rule evaluated deterministically', !!bizRule);
  record('3.2 Business rule includes formula or condition', bizRule?.formulaOrCondition?.includes('quantity') && bizRule?.formulaOrCondition?.includes('unit_price'));
  record('3.3 Business rule provides explicit numerical evidence (Actual 50 vs Expected 40)', !!bizRule?.examples && bizRule.examples.length > 0 && bizRule.examples[0].expected === 40);
  
  const bizRuleIssue = profile.issues?.find(i => i.issueType === 'BUSINESS_RULE_CALCULATION' || i.column.includes('total_amount'));
  record('3.4 Business rule issue has Critical severity', bizRuleIssue?.severity === 'Critical');
  record('3.5 Business rule issue contains actual vs expected values', bizRuleIssue?.actualValue !== undefined && bizRuleIssue?.expectedValue !== undefined);

  // 4. CATEGORICAL INCONSISTENCY & CLEANING INTEGRATION
  const catInconsistency = profile.categoricalInconsistencies?.find(c => c.column === 'payment_method');
  record('4.1 Categorical inconsistency detected for payment_method (UPI vs upi)', !!catInconsistency && catInconsistency.groups.length > 0);
  record('4.2 Categorical mapping contains canonical and variant representations', catInconsistency?.groups[0]?.canonical === 'UPI' && catInconsistency?.groups[0]?.variants.includes('upi'));
  
  const catIssue = profile.issues?.find(i => i.column === 'payment_method');
  record('4.3 Categorical issue provides remediation transformType MAP_VALUES', catIssue?.remediation?.transformType === 'MAP_VALUES');

  // 5. DETERMINISTIC HEALTH SCORE & POTENTIAL QUALITY IMPROVEMENT
  record('5.1 Health score is calculated between 0 and 100', profile.overallQualityScore !== undefined && profile.overallQualityScore >= 0 && profile.overallQualityScore <= 100);
  record('5.2 Health score contributors list is present and explainable', !!profile.healthScoreContributors && profile.healthScoreContributors.length > 0);
  
  const totalPenalties = (profile.healthScoreContributors || []).reduce((acc, c) => acc + (c.pointsLost || 0), 0);
  const potentialScore = Math.min(100, (profile.overallQualityScore || 0) + totalPenalties);
  record('5.3 Deterministic potential score improves current score without exceeding 100', potentialScore >= (profile.overallQualityScore || 0) && potentialScore <= 100);

  // 6. NON-DESTRUCTIVE VERIFICATION
  const rowCheck = await uds.executeQuery(sessionId, 'SELECT * FROM "sales_orders_recs_test"');
  record('6.1 Profiling was non-destructive: original source row count unchanged', rowCheck.rows.length === 2);
  record('6.2 Original malformed email remains unmodified in database', rowCheck.rows[0].email === 'raj.verma@gmail');
  record('6.3 Original total_amount remains unmodified in database', rowCheck.rows[0].total_amount === 50);

  return results;
}

if (process.argv[1]?.includes('testAiQualityRecommendationsUi')) {
  runAiQualityRecommendationsUiTests().then(res => {
    console.log(JSON.stringify(res, null, 2));
    const passed = res.filter(r => r.passed).length;
    console.log(`Summary: ${passed} / ${res.length} passed.`);
    if (passed < res.length) process.exit(1);
  });
}
