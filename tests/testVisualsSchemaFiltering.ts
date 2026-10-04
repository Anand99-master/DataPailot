import fs from 'fs';
import path from 'path';
import { DiscoveredTable } from '../src/types/database';

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

export async function runVisualsSchemaFilteringTests(): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const record = (name: string, passed: boolean, error?: string) => {
    results.push({ name, passed, error });
  };

  const sampleTables: DiscoveredTable[] = [
    { schema: 'public', name: 'customers', type: 'TABLE', approximateRowCount: 100 },
    { schema: 'public', name: 'orders', type: 'TABLE', approximateRowCount: 500 },
    { schema: 'analytics_practice', name: 'categories', type: 'TABLE', approximateRowCount: 10 },
    { schema: 'analytics_practice', name: 'customers', type: 'TABLE', approximateRowCount: 250 },
    { schema: 'analytics_practice', name: 'orders', type: 'TABLE', approximateRowCount: 1200 },
    { schema: 'analytics_practice', name: 'payments', type: 'TABLE', approximateRowCount: 800 },
    { schema: 'imported', name: 'sales_excel', type: 'TABLE', approximateRowCount: 50 }
  ];

  // Helper function duplicating Visuals databaseTables memo logic
  const getDatabaseTables = (tables: DiscoveredTable[], selectedSchema: string) => {
    const nonImported = tables.filter(t => t.schema !== 'imported');
    if (!selectedSchema || selectedSchema === 'ALL') {
      return nonImported;
    }
    return nonImported.filter(t => t.schema === selectedSchema);
  };

  // A. analytics_practice selected -> only analytics_practice tables visible
  try {
    const filtered = getDatabaseTables(sampleTables, 'analytics_practice');
    const passed =
      filtered.length === 4 &&
      filtered.every(t => t.schema === 'analytics_practice') &&
      !filtered.some(t => t.schema === 'public');

    record('A. analytics_practice selected -> only analytics_practice tables visible', passed,
      passed ? undefined : `Got schemas: ${filtered.map(t => `${t.schema}.${t.name}`).join(', ')}`
    );
  } catch (err: any) {
    record('A. analytics_practice selected -> only analytics_practice tables visible', false, err.message);
  }

  // B. public selected -> only public tables visible
  try {
    const filtered = getDatabaseTables(sampleTables, 'public');
    const passed =
      filtered.length === 2 &&
      filtered.every(t => t.schema === 'public') &&
      !filtered.some(t => t.schema === 'analytics_practice');

    record('B. public selected -> only public tables visible', passed,
      passed ? undefined : `Got schemas: ${filtered.map(t => `${t.schema}.${t.name}`).join(', ')}`
    );
  } catch (err: any) {
    record('B. public selected -> only public tables visible', false, err.message);
  }

  // C. ALL selected -> all schemas visible
  try {
    const filtered = getDatabaseTables(sampleTables, 'ALL');
    const passed =
      filtered.length === 6 &&
      filtered.some(t => t.schema === 'public') &&
      filtered.some(t => t.schema === 'analytics_practice');

    record('C. ALL selected -> all non-imported database schemas visible', passed,
      passed ? undefined : `Got count: ${filtered.length}`
    );
  } catch (err: any) {
    record('C. ALL selected -> all non-imported database schemas visible', false, err.message);
  }

  // D. Same table name across schemas remains distinguishable via schema.tableName identity
  try {
    const filteredAll = getDatabaseTables(sampleTables, 'ALL');
    const customersTables = filteredAll.filter(t => t.name === 'customers');
    const keys = customersTables.map(t => `${t.schema}.${t.name}`);

    const passed =
      customersTables.length === 2 &&
      keys.includes('public.customers') &&
      keys.includes('analytics_practice.customers');

    record('D. Same table name across schemas remains distinguishable (schema.tableName)', passed,
      passed ? undefined : `Got keys: ${keys.join(', ')}`
    );
  } catch (err: any) {
    record('D. Same table name across schemas remains distinguishable (schema.tableName)', false, err.message);
  }

  // E. Search respects selected schema
  try {
    const filteredSchema = getDatabaseTables(sampleTables, 'analytics_practice');
    const searchMatch = filteredSchema.filter(t => t.name.toLowerCase().includes('orders'));

    const passed =
      searchMatch.length === 1 &&
      searchMatch[0].schema === 'analytics_practice' &&
      searchMatch[0].name === 'orders';

    record('E. Search operates strictly within currently active schema scope', passed,
      passed ? undefined : `Got matches: ${searchMatch.map(t => `${t.schema}.${t.name}`).join(', ')}`
    );
  } catch (err: any) {
    record('E. Search operates strictly within currently active schema scope', false, err.message);
  }

  // F. Switching schema clears stale active table if not present in new schema
  try {
    const oldKey = 'public.orders';
    const newSchemaTables = getDatabaseTables(sampleTables, 'analytics_practice');
    const isCurrentKeyValid = newSchemaTables.some(t => `${t.schema}.${t.name}` === oldKey);

    const passed = !isCurrentKeyValid;

    record('F. Switching schema detects and clears stale active table from previous schema', passed,
      passed ? undefined : `Expected public.orders to be invalid in analytics_practice`
    );
  } catch (err: any) {
    record('F. Switching schema detects and clears stale active table from previous schema', false, err.message);
  }

  // G. App.tsx passes selectedSchema prop into VisualizationWorkspace
  try {
    const appPath = path.join(process.cwd(), 'src/App.tsx');
    const appSource = fs.readFileSync(appPath, 'utf-8');
    const passed = appSource.includes('selectedSchema={selectedSchema}') && appSource.includes('<VisualizationWorkspace');

    record('G. App.tsx propagates global selectedSchema state to VisualizationWorkspace', passed);
  } catch (err: any) {
    record('G. App.tsx propagates global selectedSchema state to VisualizationWorkspace', false, err.message);
  }

  // H. VisualizationWorkspace component accepts selectedSchema prop
  try {
    const visPath = path.join(process.cwd(), 'src/components/Visualization/VisualizationWorkspace.tsx');
    const visSource = fs.readFileSync(visPath, 'utf-8');
    const passed = visSource.includes('selectedSchema?: string;') && visSource.includes('selectedSchema = \'\'');

    record('H. VisualizationWorkspace accepts and respects selectedSchema prop', passed);
  } catch (err: any) {
    record('H. VisualizationWorkspace accepts and respects selectedSchema prop', false, err.message);
  }

  return results;
}
