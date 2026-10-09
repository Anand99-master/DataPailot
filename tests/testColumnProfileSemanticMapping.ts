import { DataQualityService } from '../server/services/DataQualityService';
import { UnifiedDataLayer } from '../server/import/UnifiedDataLayer';
import { ColumnMetadata } from '../src/types/import';

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

export async function runColumnProfileSemanticMappingTests(): Promise<TestResult[]> {
  const results: TestResult[] = [];

  function record(name: string, condition: boolean, message?: string) {
    if (condition) {
      results.push({ name, passed: true });
    } else {
      results.push({ name, passed: false, error: message || 'Assertion failed' });
    }
  }

  const sessionId = 'test_col_profile_session';
  const uds = UnifiedDataLayer.getInstance();

  // Test Customer & Sales messy dataset matching Section 4 specification
  const testColumns: ColumnMetadata[] = [
    { name: 'Customer_ID', dataType: 'text', isNullable: false, nullCount: 0, sampleValues: ['C101', 'C102', 'C103'] },
    { name: 'Customer_Name', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['Raj Verma', 'Alice Smith'] },
    { name: 'Email', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['raj.verma@gmail', 'alice@example.com'] },
    { name: 'Phone', dataType: 'integer', isNullable: true, nullCount: 0, sampleValues: [9876543210, 9876543211] },
    { name: 'Quantity', dataType: 'integer', isNullable: true, nullCount: 0, sampleValues: [1, 5, 2] },
    { name: 'Unit_Price', dataType: 'numeric', isNullable: true, nullCount: 0, sampleValues: [55000, 1200] },
    { name: 'Total_Amount', dataType: 'numeric', isNullable: true, nullCount: 0, sampleValues: [50000, 6000] },
    { name: 'Order_Date', dataType: 'date', isNullable: true, nullCount: 0, sampleValues: ['2026-01-05', '2026-01-06'] },
    { name: 'Region', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: ['West', 'East', 'North', 'South'] }
  ];

  const testRows = [
    {
      Customer_ID: 'C101',
      Customer_Name: 'Raj Verma',
      Email: 'raj.verma@gmail',
      Phone: 9876543210,
      Quantity: 1,
      Unit_Price: 55000,
      Total_Amount: 50000,
      Order_Date: '2026-01-05',
      Region: 'West'
    },
    {
      Customer_ID: 'C102',
      Customer_Name: 'Alice Smith',
      Email: 'alice@example.com',
      Phone: 9876543211,
      Quantity: 5,
      Unit_Price: 1200,
      Total_Amount: 6000,
      Order_Date: '2026-01-06',
      Region: 'East'
    }
  ];

  await uds.registerDataset(sessionId, {
    sourceName: 'customer_sales_profile_test.csv',
    fileType: 'CSV',
    columns: testColumns,
    rows: testRows
  });

  const profile = await DataQualityService.profile(
    sessionId,
    'imported',
    'customer_sales_profile_test',
    true
  );

  // 1. Column Profile table shows non-empty, non-"unknown" semanticType
  const expectedClassifications: Record<string, { physical: string; semantic: string }> = {
    'Customer_ID': { physical: 'text', semantic: 'identifier' },
    'Customer_Name': { physical: 'text', semantic: 'name/person' },
    'Email': { physical: 'text', semantic: 'email' },
    'Phone': { physical: 'integer', semantic: 'phone' },
    'Quantity': { physical: 'integer', semantic: 'quantity/count' },
    'Unit_Price': { physical: 'numeric', semantic: 'currency/price' },
    'Total_Amount': { physical: 'numeric', semantic: 'currency/price' },
    'Order_Date': { physical: 'date', semantic: 'date/timestamp' },
    'Region': { physical: 'text', semantic: 'category' }
  };

  for (const [colName, expected] of Object.entries(expectedClassifications)) {
    const colProfile = profile.columns[colName] || Object.values(profile.columns).find(c => c.columnName.toLowerCase() === colName.toLowerCase());
    
    record(
      `1. Column "${colName}" has non-empty, non-unknown semanticType: expected "${expected.semantic}"`,
      Boolean(colProfile && colProfile.semanticType && colProfile.semanticType !== 'unknown' && colProfile.semanticType === expected.semantic),
      `Got semanticType: ${colProfile?.semanticType}`
    );

    record(
      `2. Column "${colName}" preserves physicalType: expected "${expected.physical}"`,
      Boolean(colProfile && (colProfile.physicalType === expected.physical || colProfile.dataType === expected.physical)),
      `Got physicalType: ${colProfile?.physicalType}, dataType: ${colProfile?.dataType}`
    );

    record(
      `3. Column "${colName}" conforms to canonical model { columnName, physicalType, semanticType, missingPct, uniquePct, qualityStatus }`,
      Boolean(
        colProfile &&
        colProfile.columnName &&
        colProfile.physicalType &&
        colProfile.semanticType &&
        typeof colProfile.missingPct === 'number' &&
        typeof colProfile.uniquePct === 'number' &&
        colProfile.qualityStatus
      ),
      `Missing fields on ${colName}: ${JSON.stringify({
        colName: colProfile?.columnName,
        physical: colProfile?.physicalType,
        semantic: colProfile?.semanticType,
        missingPct: colProfile?.missingPct,
        uniquePct: colProfile?.uniquePct,
        status: colProfile?.qualityStatus
      })}`
    );
  }

  // 4. Verify no other tabs or quality metrics are broken
  record('4.1 overallQualityScore exists and is a valid number',
    typeof profile.overallQualityScore === 'number' && profile.overallQualityScore >= 0 && profile.overallQualityScore <= 100,
    `Score: ${profile.overallQualityScore}`
  );

  record('4.2 issues array is populated with deterministic issues',
    Array.isArray(profile.issues) && profile.issues.length > 0,
    `Issues count: ${profile.issues?.length}`
  );

  record('4.3 healthScoreContributors are generated',
    Array.isArray(profile.healthScoreContributors) && profile.healthScoreContributors.length > 0,
    `Contributors count: ${profile.healthScoreContributors?.length}`
  );

  return results;
}
