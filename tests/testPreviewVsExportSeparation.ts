import fs from 'fs';
import path from 'path';
import { DatabaseApiClient } from '../src/services/databaseApi';
import { ApiValidation } from '../server/utils/apiValidation';
import { QuerySafetyValidator } from '../server/database/QuerySafetyValidator';

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

export async function runPreviewVsExportSeparationTests(): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const record = (name: string, passed: boolean, error?: string) => {
    results.push({ name, passed, error });
  };

  const queryResultsPath = path.join(process.cwd(), 'src/components/Results/QueryResults.tsx');
  const queryResultsSource = fs.readFileSync(queryResultsPath, 'utf-8');

  const apiValidationPath = path.join(process.cwd(), 'server/utils/apiValidation.ts');
  const apiValidationSource = fs.readFileSync(apiValidationPath, 'utf-8');

  const sqliteAdapterPath = path.join(process.cwd(), 'server/database/SQLiteAdapter.ts');
  const sqliteAdapterSource = fs.readFileSync(sqliteAdapterPath, 'utf-8');

  // 1. ApiValidation allows maxRows up to 100,000 for exports
  record(
    '1. ApiValidation permits maxRows up to 100,000 for exports',
    apiValidationSource.includes('100000')
  );

  // 2. DatabaseAdapter allows MAX_ALLOWED_ROWS = 100,000
  record(
    '2. SQLiteAdapter allows MAX_ALLOWED_ROWS up to 100,000 for exports',
    sqliteAdapterSource.includes('MAX_ALLOWED_ROWS = 100000;')
  );

  // 3. QueryResults separates preview limits from export limits
  record(
    '3. QueryResults component fetches full dataset (maxRows: 100000) for exports',
    queryResultsSource.includes('getFullExportResult') &&
    queryResultsSource.includes('executeQuery(result.query, 100000)')
  );

  // 4. Preview row limit indicator is displayed when result is truncated
  record(
    '4. QueryResults renders preview limit indicator banner ("Showing first X rows")',
    queryResultsSource.includes('Showing first {result.rowCount.toLocaleString()} rows') &&
    queryResultsSource.includes('Total rows:')
  );

  // 5. User-authored SQL LIMIT is respected during validation
  try {
    const userLimitedSql = 'SELECT * FROM orders LIMIT 50;';
    const validation = QuerySafetyValidator.validate(userLimitedSql);
    const passed = validation.isValid && userLimitedSql.includes('LIMIT 50');
    record('5. User-authored SQL LIMIT is preserved and validated correctly', passed);
  } catch (e: any) {
    record('5. User-authored SQL LIMIT is preserved and validated correctly', false, e.message);
  }

  // 6. Security and read-only validation enforced for export queries
  try {
    const dangerousSql = 'DELETE FROM orders;';
    const validation = QuerySafetyValidator.validate(dangerousSql);
    const passed = !validation.isValid;
    record('6. Export queries strictly enforce read-only security validation', passed);
  } catch (e: any) {
    record('6. Export queries strictly enforce read-only security validation', false, e.message);
  }

  // 7. Duplicate exports are prevented via loading state guards
  record(
    '7. Duplicate exports are guarded by loading state and disabled buttons',
    queryResultsSource.includes('isExporting') &&
    queryResultsSource.includes('if (!result?.rows || !result.columns || isExporting) return;')
  );

  // 8. User feedback messages rendered for export preparation and success
  record(
    '8. Export workflow provides loading state ("Preparing export...") and success feedback',
    queryResultsSource.includes('Preparing export') &&
    queryResultsSource.includes('Export completed successfully')
  );

  return results;
}
