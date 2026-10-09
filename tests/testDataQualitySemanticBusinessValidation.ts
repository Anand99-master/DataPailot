import { DataQualityService } from '../server/services/DataQualityService';
import { UnifiedDataLayer } from '../server/import/UnifiedDataLayer';
import { ColumnMetadata } from '../src/types/import';
import { DataQualitySemanticEngine } from '../server/services/DataQualitySemanticEngine';

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

export async function runDataQualitySemanticValidationTests(): Promise<TestResult[]> {
  const results: TestResult[] = [];

  function record(name: string, condition: boolean, message?: string) {
    if (condition) {
      results.push({ name, passed: true });
    } else {
      results.push({ name, passed: false, error: message || 'Assertion failed' });
    }
  }

  const sessionId = 'dq_semantic_val_session';
  const uds = UnifiedDataLayer.getInstance();

  // =========================================================================
  // GOLDEN TEST DATASET FIXTURE (Customer / Sales Messy Dataset)
  // Intentionally contains:
  // - missing email & malformed email ("raj.verma@gmail", "alice@example.com")
  // - phone semantic/type issue (+91 9876543210, 9876543210, 98765-43210, invalid lengths)
  // - negative quantity (-2)
  // - invalid numeric formatting ("$1,200.00", "₹55,000")
  // - negative total amount (-100)
  // - repeated emails/phones (potential duplicate entity)
  // - inconsistent categories (UPI / upi, Card / CARD, Cash / CASH, West /  west / WEST / Wst)
  // - mixed date formats ("2026-01-05", "05/01/2026", "Jan 06 2026")
  // - whitespace/case inconsistencies
  // - arithmetic inconsistency: Quantity (1) * Unit_Price (55000) != Total_Amount (50000)
  // - statistical outliers (999999)
  // - placeholders ("N/A", "unknown", "-")
  // =========================================================================
  const goldenColumns: ColumnMetadata[] = [
    { name: 'customer_id', dataType: 'integer', isNullable: false, nullCount: 0, sampleValues: [1, 2, 3] },
    { name: 'customer_name', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['Raj Verma', 'Alice Smith'] },
    { name: 'email', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['raj.verma@gmail', 'alice@example.com'] },
    { name: 'phone', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['+91 9876543210', '9876543210'] },
    { name: 'region', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['West', ' west', 'WEST', 'Wst'] },
    { name: 'payment_method', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['UPI', 'upi', 'Card', 'CARD', 'Cash'] },
    { name: 'order_date', dataType: 'date', isNullable: true, nullCount: 0, sampleValues: ['2026-01-05', '05/01/2026', 'Jan 06 2026'] },
    { name: 'quantity', dataType: 'integer', isNullable: true, nullCount: 0, sampleValues: [1, -2, 5] },
    { name: 'unit_price', dataType: 'numeric', isNullable: true, nullCount: 0, sampleValues: [55000, 1200] },
    { name: 'total_amount', dataType: 'numeric', isNullable: true, nullCount: 0, sampleValues: [50000, -100] },
    { name: 'discount_pct', dataType: 'numeric', isNullable: true, nullCount: 0, sampleValues: [10, 135] },
    { name: 'notes', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['N/A', 'unknown', '-'] }
  ];

  const goldenRows = [
    {
      customer_id: 101,
      customer_name: 'Raj Verma',
      email: 'raj.verma@gmail', // Malformed email: missing TLD extension (.com)
      phone: '+91 9876543210',
      region: 'West',
      payment_method: 'UPI',
      order_date: '2026-01-05',
      quantity: 1,
      unit_price: 55000,
      total_amount: 50000, // Arithmetic mismatch: 1 * 55000 != 50000
      discount_pct: 10,
      notes: 'Active customer'
    },
    {
      customer_id: 102,
      customer_name: 'Alice Smith',
      email: 'alice@example.com',
      phone: '9876543210', // Repeated phone number with customer 101 (different format)
      region: ' west', // Leading whitespace variant
      payment_method: 'upi', // Lowercase variant
      order_date: '05/01/2026', // Slash format
      quantity: -2, // Negative quantity domain violation
      unit_price: 1200,
      total_amount: -2400, // Negative amount
      discount_pct: 15,
      notes: 'N/A' // Placeholder
    },
    {
      customer_id: 103,
      customer_name: 'Bob Jones',
      email: 'bob.jones@example.com',
      phone: '98765-43210', // Hyphenated format
      region: 'WEST', // Uppercase variant
      payment_method: 'Card',
      order_date: 'Jan 06 2026', // Textual month format
      quantity: 2,
      unit_price: 2500,
      total_amount: 5000,
      discount_pct: 135, // Out of range percentage (> 100%)
      notes: 'unknown' // Placeholder
    },
    {
      customer_id: 104,
      customer_name: 'Charlie Brown',
      email: 'raj.verma@gmail', // Repeated email (potential duplicate entity)
      phone: '12345', // Invalid phone length (< 7 digits)
      region: 'Wst', // Abbreviation variant
      payment_method: 'CARD', // Uppercase variant
      order_date: '2026-01-07',
      quantity: 1,
      unit_price: 999999, // Statistical outlier
      total_amount: 999999,
      discount_pct: 5,
      notes: '-' // Placeholder
    },
    {
      customer_id: 105,
      customer_name: 'Diana Prince',
      email: '', // Empty email
      phone: null, // Null phone
      region: 'North',
      payment_method: 'Cash',
      order_date: '2026-01-08',
      quantity: 3,
      unit_price: 100,
      total_amount: 300,
      discount_pct: 0,
      notes: 'Verified'
    },
    // Exact duplicate of row 5 to ensure exact duplicate detection is preserved
    {
      customer_id: 105,
      customer_name: 'Diana Prince',
      email: '',
      phone: null,
      region: 'North',
      payment_method: 'Cash',
      order_date: '2026-01-08',
      quantity: 3,
      unit_price: 100,
      total_amount: 300,
      discount_pct: 0,
      notes: 'Verified'
    }
  ];

  await uds.registerDataset(sessionId, {
    sourceName: 'golden_customer_sales_messy.csv',
    fileType: 'CSV',
    columns: goldenColumns,
    rows: goldenRows
  });

  try {
    const profile = await DataQualityService.profile(
      sessionId,
      'imported',
      'golden_customer_sales_messy',
      true
    );

    // =======================================================================
    // A. SEMANTIC TYPE INFERENCE
    // =======================================================================
    record('A.1 Email column inferred as semantic type "email"',
      profile.columns['email']?.semanticType === 'email',
      `Got: ${profile.columns['email']?.semanticType}`
    );
    record('A.2 Customer_id inferred as semantic type "identifier"',
      profile.columns['customer_id']?.semanticType === 'identifier',
      `Got: ${profile.columns['customer_id']?.semanticType}`
    );
    record('A.3 Unit_price inferred as semantic type "currency/price"',
      profile.columns['unit_price']?.semanticType === 'currency/price',
      `Got: ${profile.columns['unit_price']?.semanticType}`
    );
    record('A.4 Discount_pct inferred as semantic type "percentage"',
      profile.columns['discount_pct']?.semanticType === 'percentage',
      `Got: ${profile.columns['discount_pct']?.semanticType}`
    );
    record('A.5 Quantity inferred as semantic type "quantity/count"',
      profile.columns['quantity']?.semanticType === 'quantity/count',
      `Got: ${profile.columns['quantity']?.semanticType}`
    );
    record('A.6 Region inferred as semantic type "geographic field" or "category"',
      ['geographic field', 'category'].includes(profile.columns['region']?.semanticType || ''),
      `Got: ${profile.columns['region']?.semanticType}`
    );

    // =======================================================================
    // B. PHONE SEMANTIC DETECTION
    // =======================================================================
    const phoneCol = profile.columns['phone'];
    record('B.1 Phone column inferred as semantic type "phone"',
      phoneCol?.semanticType === 'phone',
      `Got: ${phoneCol?.semanticType}`
    );
    record('B.2 Phone column does NOT trigger "Expected integer" or false type inconsistency',
      (phoneCol?.typeConsistencyPercentage ?? 0) === 100,
      `Got consistency: ${phoneCol?.typeConsistencyPercentage}`
    );
    record('B.3 Inconsistent phone formatting detected and recommended as text standardization',
      profile.issues!.some(i => i.column === 'phone' && i.issue.toLowerCase().includes('phone')),
      'Phone format issue missing'
    );

    // =======================================================================
    // C. EMAIL VALIDATION
    // =======================================================================
    const emailIssue = profile.issues!.find(i => i.column === 'email' && i.issueType === 'EMAIL_SYNTAX');
    record('C.1 Malformed email "raj.verma@gmail" flagged with Invalid Email Syntax',
      !!emailIssue,
      'Missing invalid email issue'
    );
    record('C.2 Email issue has Critical severity',
      emailIssue?.severity === 'Critical',
      `Expected Critical, got: ${emailIssue?.severity}`
    );
    record('C.3 Sensitive email value is masked in samples (e.g. r***@gmail)',
      Boolean(emailIssue?.maskedSampleValues && emailIssue.maskedSampleValues.some(s => s.includes('***'))),
      `Masked sample: ${JSON.stringify(emailIssue?.maskedSampleValues)}`
    );

    // =======================================================================
    // D. POTENTIAL DUPLICATE ENTITY DETECTION
    // =======================================================================
    record('D.1 Potential Duplicate Entities array exists',
      Boolean(profile.potentialDuplicateEntities && profile.potentialDuplicateEntities.length > 0),
      'potentialDuplicateEntities was empty'
    );
    const emailDupEntity = profile.potentialDuplicateEntities?.find(p => p.column === 'email');
    record('D.2 Repeated email entity detected as potential duplicate',
      Boolean(emailDupEntity && emailDupEntity.duplicateGroupsCount >= 1),
      `Got: ${JSON.stringify(emailDupEntity)}`
    );
    record('D.3 Duplicate entity label is explanatory ("Repeated contact value" or "Potential duplicate entity")',
      Boolean(emailDupEntity && ['Repeated contact value', 'Potential duplicate entity'].includes(emailDupEntity.label)),
      `Got label: ${emailDupEntity?.label}`
    );

    // =======================================================================
    // E. EXACT DUPLICATE DETECTION REMAINS CORRECT
    // =======================================================================
    record('E.1 Exact full-row duplicate count is exactly 1',
      profile.duplicateRowCount === 1,
      `Expected 1, got: ${profile.duplicateRowCount}`
    );
    record('E.2 Exact full-row duplicates remain distinct from potential entity duplicates',
      profile.duplicateRowCount !== profile.potentialDuplicateEntities?.length,
      'Full row duplicates conflated with entity duplicates'
    );

    // =======================================================================
    // F. CATEGORICAL CONSISTENCY
    // =======================================================================
    record('F.1 Categorical inconsistencies detected for payment_method or region',
      Boolean(profile.categoricalInconsistencies && profile.categoricalInconsistencies.length > 0),
      'No categorical inconsistencies detected'
    );
    const paymentCat = profile.categoricalInconsistencies?.find(c => c.column === 'payment_method');
    const regionCat = profile.categoricalInconsistencies?.find(c => c.column === 'region');
    record('F.2 Variant case groups detected (e.g. UPI vs upi, Card vs CARD)',
      Boolean(paymentCat && paymentCat.groups.some(g => g.variants.length > 0)),
      `Payment cat groups: ${JSON.stringify(paymentCat?.groups)}`
    );
    record('F.3 Whitespace and abbreviation variants detected (e.g. " west", "Wst" -> "West")',
      Boolean(regionCat && regionCat.groups.some(g => g.variants.length > 0)),
      `Region cat groups: ${JSON.stringify(regionCat?.groups)}`
    );

    // =======================================================================
    // G. DATE FORMAT CONSISTENCY
    // =======================================================================
    record('G.1 Mixed date formats detected in order_date',
      Boolean(profile.dateConsistency && profile.dateConsistency.some(d => d.column === 'order_date' && d.mixedFormats.length > 1)),
      `Date consistency: ${JSON.stringify(profile.dateConsistency)}`
    );
    const dateIssue = profile.issues!.find(i => i.column === 'order_date' && i.issueType === 'MIXED_DATE_FORMATS');
    record('G.2 Date issue recommends ISO YYYY-MM-DD standardization',
      Boolean(dateIssue && dateIssue.recommendedAction.includes('YYYY-MM-DD')),
      `Recommendation: ${dateIssue?.recommendedAction}`
    );

    // =======================================================================
    // H. NUMERIC & DOMAIN VALIDATION
    // =======================================================================
    const negQtyIssue = profile.issues!.find(i => i.column === 'quantity' && i.issue.toLowerCase().includes('negative'));
    record('H.1 Negative quantity detected as domain violation',
      Boolean(negQtyIssue && negQtyIssue.severity === 'Critical'),
      `Got negQtyIssue: ${JSON.stringify(negQtyIssue)}`
    );
    const pctIssue = profile.issues!.find(i => i.column === 'discount_pct' && i.issueType === 'DOMAIN_RANGE_PERCENTAGE');
    record('H.2 Percentage > 100% detected as domain range violation',
      Boolean(pctIssue),
      'Missing percentage domain violation'
    );

    // =======================================================================
    // I & J. CROSS-COLUMN BUSINESS RULES & ARITHMETIC TOLERANCE
    // =======================================================================
    record('I.1 Multi-column business rule evaluated (Total_Amount = Quantity × Unit_Price)',
      Boolean(profile.businessRules && profile.businessRules.some(b => b.ruleName.includes('quantity') || b.ruleName.includes('unit_price') || b.ruleName.includes('total_amount'))),
      `Business rules: ${JSON.stringify(profile.businessRules)}`
    );
    const calcRule = profile.businessRules?.find(b => b.ruleType === 'arithmetic');
    record('J.1 Arithmetic mismatch (1 * 55000 != 50000) correctly flagged with difference',
      Boolean(calcRule && calcRule.affectedRowCount >= 1 && calcRule.examples.some(e => e.expected === 55000)),
      `Calc rule: ${JSON.stringify(calcRule)}`
    );
    record('K.1 Tolerance parameter exists on arithmetic business rule',
      Boolean(calcRule && calcRule.tolerance !== undefined && calcRule.tolerance <= 0.05),
      `Tolerance: ${calcRule?.tolerance}`
    );

    // =======================================================================
    // L. PLACEHOLDER / MISSING VALUE DETECTION
    // =======================================================================
    const notesCol = profile.columns['notes'];
    record('L.1 Placeholders ("N/A", "unknown", "-") detected distinctly from NULL',
      Boolean(notesCol?.placeholderCount && notesCol.placeholderCount >= 3),
      `Notes placeholderCount: ${notesCol?.placeholderCount}`
    );
    record('L.2 Placeholder tokens list includes expected strings',
      Boolean(notesCol?.placeholderValues && notesCol.placeholderValues.includes('n/a') || notesCol?.placeholderValues?.includes('N/A')),
      `Placeholder values: ${JSON.stringify(notesCol?.placeholderValues)}`
    );

    // =======================================================================
    // M & N. SEVERITY SCORING & EXPLAINABLE HEALTH SCORE
    // =======================================================================
    record('M.1 Severity values are strictly "Critical", "Warning", or "Info"',
      profile.issues!.every(i => ['Critical', 'Warning', 'Info'].includes(i.severity)),
      'Invalid severity detected'
    );
    record('N.1 Health score contributors list is populated and explainable',
      Boolean(profile.healthScoreContributors && profile.healthScoreContributors.length > 0),
      'healthScoreContributors was empty'
    );
    record('N.2 Contributors include distinct categories (e.g. Semantic, Business Rules)',
      Boolean(profile.healthScoreContributors?.some(c => c.category.includes('Semantic') || c.category.includes('Business Rule'))),
      `Contributors: ${JSON.stringify(profile.healthScoreContributors)}`
    );
    record('N.3 Overall Health Score is bounded between 0 and 100',
      profile.overallQualityScore! >= 0 && profile.overallQualityScore! <= 100,
      `Score: ${profile.overallQualityScore}`
    );

    // =======================================================================
    // P & Q. RECOMMENDATION & DATA CLEANING INTEGRATION MAPPING
    // =======================================================================
    const issuesWithRemediation = profile.issues!.filter(i => !!i.remediation);
    record('P.1 Issues provide concrete remediation transformTypes (e.g. TEXT_CLEAN, MAP_VALUES)',
      issuesWithRemediation.length > 0,
      'No issues have remediation transformType'
    );
    const mapValRemediation = profile.issues!.find(i => i.remediation?.transformType === 'MAP_VALUES');
    record('Q.1 Categorical inconsistency maps to MAP_VALUES cleaning operation',
      Boolean(mapValRemediation),
      'Missing MAP_VALUES remediation'
    );
    const dateRemediation = profile.issues!.find(i => i.remediation?.transformType === 'STANDARDIZE_DATE');
    record('Q.2 Mixed date formats maps to STANDARDIZE_DATE cleaning operation',
      Boolean(dateRemediation),
      'Missing STANDARDIZE_DATE remediation'
    );

    // =======================================================================
    // T. SECURITY & DATA MASKING
    // =======================================================================
    const hasRawEmailInIssueDesc = profile.issues!.some(i => i.issue.includes('raj.verma@gmail') && !i.issue.includes('***'));
    record('T.1 Unmasked raw email is NOT leaked in top-level issue descriptions',
      !hasRawEmailInIssueDesc,
      'Raw email found unmasked in issue text'
    );

  } catch (err: any) {
    record('Data Quality 2.0 Golden Dataset Suite Execution', false, err.message);
  }

  return results;
}

if (process.argv[1]?.includes('testDataQualitySemanticBusinessValidation')) {
  runDataQualitySemanticValidationTests().then(results => {
    let passed = 0;
    let failed = 0;
    for (const r of results) {
      if (r.passed) {
        passed++;
        console.log(`  ✓ PASS: ${r.name}`);
      } else {
        failed++;
        console.error(`  ✗ FAIL: ${r.name} -> ${r.error}`);
      }
    }
    console.log(`\nTOTAL: ${passed}/${results.length} PASSED (${failed} failed)`);
    if (failed > 0) process.exit(1);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
