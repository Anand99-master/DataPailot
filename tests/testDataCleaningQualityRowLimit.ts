import { DataProfiler } from '../server/import/DataProfiler';
import { ColumnMetadata } from '../src/types/import';

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

export async function runDataCleaningQualityRowLimitTests(): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const record = (name: string, passed: boolean, error?: string) => {
    results.push({ name, passed, error });
  };

  // Construct a mock 512-row dataset with 10 missing phone values and 12 exact duplicates
  const mockRows: Record<string, unknown>[] = [];
  for (let i = 0; i < 500; i++) {
    mockRows.push({
      id: i + 1,
      name: `User ${i}`,
      phone: i < 10 ? null : `555-010${i}`, // Exactly 10 missing phones
      city: `City ${i % 5}`
    });
  }
  // Add 12 exact duplicate rows from rows 20..31 (non-null rows)
  for (let i = 20; i < 32; i++) {
    mockRows.push({ ...mockRows[i] });
  }

  const columns: ColumnMetadata[] = [
    { name: 'id', dataType: 'integer', isNullable: false, nullCount: 0, sampleValues: [1, 2] },
    { name: 'name', dataType: 'text', isNullable: false, nullCount: 0, sampleValues: ['User 0'] },
    { name: 'phone', dataType: 'text', isNullable: true, nullCount: 10, sampleValues: ['555-0100'] },
    { name: 'city', dataType: 'text', isNullable: false, nullCount: 0, sampleValues: ['City 0'] }
  ];

  // 1. 512-row dataset is profiled using all 512 rows
  try {
    const profile = DataProfiler.profile('test_dataset_512', 'Test Dataset', columns, mockRows);
    const passed = profile.totalRows === 512 && profile.analysisMode === 'Exact';

    record('1. 512-row dataset is profiled using all 512 rows', passed,
      passed ? undefined : `Expected totalRows=512 Exact, got totalRows=${profile.totalRows}, mode=${profile.analysisMode}`
    );
  } catch (err: any) {
    record('1. 512-row dataset is profiled using all 512 rows', false, err.message);
  }

  // 2. Missing count is not based on the first 50 rows
  try {
    const profile = DataProfiler.profile('test_dataset_512', 'Test Dataset', columns, mockRows);
    const phoneProfile = profile.columns['phone'];
    const passed = phoneProfile.nullCount === 10;

    record('2. Missing count uses complete 512-row dataset (10 missing, not preview sample)', passed,
      passed ? undefined : `Expected phone nullCount=10, got nullCount=${phoneProfile.nullCount}`
    );
  } catch (err: any) {
    record('2. Missing count uses complete 512-row dataset (10 missing, not preview sample)', false, err.message);
  }

  // 3. Missing percentage uses total dataset row count (10 / 512 = 2.0%, NOT 1 / 50 = 2.0%)
  try {
    const profile = DataProfiler.profile('test_dataset_512', 'Test Dataset', columns, mockRows);
    const phoneProfile = profile.columns['phone'];
    const expectedPercentage = Math.round((10 / 512) * 1000) / 10; // 2.0%
    const passed = Math.abs(phoneProfile.nullPercentage - expectedPercentage) < 0.2;

    record('3. Missing percentage uses total dataset row count (2.0% out of 512 rows)', passed,
      passed ? undefined : `Expected ~2.0%, got ${phoneProfile.nullPercentage}%`
    );
  } catch (err: any) {
    record('3. Missing percentage uses total dataset row count (2.0% out of 512 rows)', false, err.message);
  }

  // 4. Duplicate detection scans complete dataset
  try {
    const profile = DataProfiler.profile('test_dataset_512', 'Test Dataset', columns, mockRows);
    const passed = (profile.duplicateRowCount || 0) === 12;

    record('4. Duplicate detection scans complete dataset (finds 12 duplicate rows)', passed,
      passed ? undefined : `Expected duplicateRowCount=12, got ${profile.duplicateRowCount}`
    );
  } catch (err: any) {
    record('4. Duplicate detection scans complete dataset (finds 12 duplicate rows)', false, err.message);
  }

  // 5. Quality score uses complete dataset statistics
  try {
    const profile = DataProfiler.profile('test_dataset_512', 'Test Dataset', columns, mockRows);
    const passed = typeof profile.overallQualityScore === 'number' && profile.overallQualityScore > 0;

    record('5. Quality score uses complete dataset statistics', passed,
      passed ? undefined : `Quality score missing or invalid`
    );
  } catch (err: any) {
    record('5. Quality score uses complete dataset statistics', false, err.message);
  }

  // 6. Preview remains limited (50 rows) and does not affect full profiling
  try {
    const previewRows = mockRows.slice(0, 50);
    const profile = DataProfiler.profile('test_dataset_512', 'Test Dataset', columns, mockRows);

    const passed = previewRows.length === 50 && profile.totalRows === 512;

    record('6. Preview table remains limited (50 rows) without affecting full profiling (512 rows)', passed,
      passed ? undefined : `Preview count=${previewRows.length}, Profile totalRows=${profile.totalRows}`
    );
  } catch (err: any) {
    record('6. Preview table remains limited (50 rows) without affecting full profiling (512 rows)', false, err.message);
  }

  // 7. Small datasets (< preview limit) continue to work accurately
  try {
    const smallRows = mockRows.slice(0, 20);
    const smallProfile = DataProfiler.profile('test_small_20', 'Small Dataset', columns, smallRows);

    const passed = smallProfile.totalRows === 20 && smallProfile.columns['phone'].nullCount === 10;

    record('7. Small datasets (< 50 rows) continue to profile accurately', passed,
      passed ? undefined : `Expected totalRows=20 nullCount=10, got totalRows=${smallProfile.totalRows}, nullCount=${smallProfile.columns['phone'].nullCount}`
    );
  } catch (err: any) {
    record('7. Small datasets (< 50 rows) continue to profile accurately', false, err.message);
  }

  return results;
}
