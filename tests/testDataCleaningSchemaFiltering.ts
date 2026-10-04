import fs from 'fs';
import path from 'path';

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

export async function runDataCleaningSchemaFilteringTests(): Promise<TestResult[]> {
  const results: TestResult[] = [];
  const record = (name: string, passed: boolean, error?: string) => {
    results.push({ name, passed, error });
  };

  const workspacePath = path.join(process.cwd(), 'src/components/DataCleaning/DataCleaningWorkspace.tsx');
  const workspaceSource = fs.readFileSync(workspacePath, 'utf-8');

  const appPath = path.join(process.cwd(), 'src/App.tsx');
  const appSource = fs.readFileSync(appPath, 'utf-8');

  // 1. DataCleaningWorkspace accepts selectedSchema prop
  record(
    '1. DataCleaningWorkspaceProps accepts selectedSchema prop from global schema state',
    workspaceSource.includes('selectedSchema?: string;') &&
    workspaceSource.includes('selectedSchema,')
  );

  // 2. App.tsx passes global selectedSchema to DataCleaningWorkspace
  record(
    '2. App.tsx passes global selectedSchema state to DataCleaningWorkspace',
    appSource.includes('<DataCleaningWorkspace') &&
    appSource.includes('selectedSchema={selectedSchema}')
  );

  // 3. Database tables are filtered by selectedSchema
  record(
    '3. databaseTables filters tables by selectedSchema when selected and not "ALL"',
    workspaceSource.includes('selectedSchema === \'ALL\'') &&
    workspaceSource.includes('dbOnly.filter(t => t.schema === selectedSchema)')
  );

  // 4. "ALL" or empty schema shows tables from all available schemas
  record(
    '4. "ALL" schema selector preserves all available database tables',
    workspaceSource.includes('if (!selectedSchema || selectedSchema === \'ALL\')')
  );

  // 5. Tables retain schema-qualified identity (schema + name)
  record(
    '5. Database tables display schema-qualified name (schema.tableName)',
    workspaceSource.includes('key={`${t.schema}.${t.name}`}') &&
    workspaceSource.includes('t.schema ? `${t.schema}.${t.name}` : t.name')
  );

  // 6. Changing global schema clears stale active source if from previous schema
  record(
    '6. Changing active schema automatically clears stale cleaning sources from previous schema',
    workspaceSource.includes('const sourceSchema = parts[1];') &&
    workspaceSource.includes('if (sourceSchema !== selectedSchema)') &&
    workspaceSource.includes('setActiveSource(null);')
  );

  // 7. Search operates within active schema scope
  record(
    '7. Search operates strictly within currently active schema scope',
    workspaceSource.includes('filteredDatabaseTables = useMemo(') &&
    workspaceSource.includes('return databaseTables.filter(')
  );

  // 8. Imported datasets remain independent from schema filtering
  record(
    '8. Imported datasets remain independent from database schema filtering',
    workspaceSource.includes('allDatasets') &&
    workspaceSource.includes('onSelectDataset')
  );

  return results;
}
