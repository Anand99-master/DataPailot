import {
  buildAnalysisSourceOptions,
  resolveCurrentAnalysisSource,
  AnalysisSourceOption
} from '../src/utils/analysisCompatibility';

function assertTest(name: string, condition: boolean, details?: string) {
  if (condition) {
    console.log(`  ✓ PASS: ${name}`);
  } else {
    console.error(`  ✗ FAIL: ${name} ${details ? `-> ${details}` : ''}`);
    process.exitCode = 1;
  }
}

export async function runAnalysisToolkitDataSourceSelectorTests() {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  function recordTest(name: string, condition: boolean, details?: string) {
    if (condition) {
      console.log(`  ✓ PASS: ${name}`);
      results.push({ name, passed: true });
    } else {
      console.error(`  ✗ FAIL: ${name} ${details ? `-> ${details}` : ''}`);
      results.push({ name, passed: false, error: details || 'Condition failed' });
      process.exitCode = 1;
    }
  }

  console.log('\n--- TESTING ANALYSIS TOOLKIT DATA SOURCE SELECTOR & CANONICAL METADATA ---');

  // 1. Mock canonical imported datasets with renamed user-facing display names
  const mockImportedDatasets = [
    {
      datasetId: 'ds_cust_101',
      name: 'customer_Demo_Dataset',
      tableName: 'datapilot_full_demo_dataset',
      rowCount: 310
    },
    {
      datasetId: 'ds_prod_102',
      name: 'product_Demo_Dataset',
      tableName: 'datapilot_full_demo_dataset_1',
      rowCount: 150
    },
    {
      datasetId: 'ds_reg_103',
      name: 'region_Demo_Dataset',
      tableName: 'datapilot_full_demo_dataset_2',
      rowCount: 50
    },
    {
      datasetId: 'ds_ord_104',
      name: 'order_Demo_Dataset',
      tableName: 'datapilot_full_demo_dataset_3',
      rowCount: 1200
    },
    {
      datasetId: 'ds_item_105',
      name: 'order_item_Demo_Dataset',
      tableName: 'datapilot_full_demo_dataset_4',
      rowCount: 3500
    }
  ];

  // 2. Mock discovered database tables (including SQLite main.* tables and imported tables)
  const mockDatabaseTables = [
    { schema: 'main', name: 'customers', type: 'TABLE', approximateRowCount: 500 },
    { schema: 'main', name: 'order_items', type: 'TABLE', approximateRowCount: 2000 },
    { schema: 'main', name: 'orders', type: 'TABLE', approximateRowCount: 800 },
    { schema: 'main', name: 'products', type: 'TABLE', approximateRowCount: 120 },
    { schema: 'imported', name: 'datapilot_full_demo_dataset', type: 'TABLE', approximateRowCount: 310 },
    { schema: 'imported', name: 'datapilot_full_demo_dataset_1', type: 'TABLE', approximateRowCount: 150 },
    { schema: 'imported', name: 'datapilot_full_demo_dataset_2', type: 'TABLE', approximateRowCount: 50 },
    { schema: 'imported', name: 'datapilot_full_demo_dataset_3', type: 'TABLE', approximateRowCount: 1200 },
    { schema: 'imported', name: 'datapilot_full_demo_dataset_4', type: 'TABLE', approximateRowCount: 3500 }
  ];

  // Build options
  const sourceOptions = buildAnalysisSourceOptions(mockDatabaseTables, mockImportedDatasets, 'sqlite');

  const importedOpts = sourceOptions.filter(s => s.sourceType === 'imported');
  const dbOpts = sourceOptions.filter(s => s.sourceType === 'database');

  // Test 1: Imported Datasets Count & Display Names
  recordTest('1. Correct count of imported datasets in selector options', importedOpts.length === 5, `Expected 5, got ${importedOpts.length}`);
  recordTest('1. First imported option displayName is "customer_Demo_Dataset"', importedOpts[0]?.displayName === 'customer_Demo_Dataset', `Got: ${importedOpts[0]?.displayName}`);
  recordTest('1. First imported option internal tableName is "datapilot_full_demo_dataset"', importedOpts[0]?.tableName === 'datapilot_full_demo_dataset', `Got: ${importedOpts[0]?.tableName}`);
  recordTest('1. All imported options have sourceType "imported"', importedOpts.every(s => s.sourceType === 'imported'), 'Expected all imported');

  // Test 2: Connected Database Tables Count & Names
  recordTest('2. Correct count of database tables in selector options', dbOpts.length === 4, `Expected 4, got ${dbOpts.length}`);
  recordTest('2. First database option displayName is "main.customers"', dbOpts[0]?.displayName === 'main.customers', `Got: ${dbOpts[0]?.displayName}`);
  recordTest('2. Database option internal tableName is "customers"', dbOpts[0]?.tableName === 'customers', `Got: ${dbOpts[0]?.tableName}`);
  recordTest('2. Database option schemaName is "main"', dbOpts[0]?.schemaName === 'main', `Got: ${dbOpts[0]?.schemaName}`);
  recordTest('2. Database option databaseType is "sqlite"', dbOpts[0]?.databaseType === 'sqlite', `Got: ${dbOpts[0]?.databaseType}`);

  // Test 3: Separation of groups - no imported table leaked into DB group
  const isSeparated = sourceOptions.every(opt => opt.sourceType === 'imported' || opt.sourceType === 'database');
  recordTest('3. Source options strictly classified into imported or database', isSeparated, 'Unclassified source options found');
  const noImportedInDb = dbOpts.every(d => !d.tableName.startsWith('datapilot_full_demo_dataset'));
  recordTest('3. No imported datasets leaked into database tables group', noImportedInDb, 'Imported table found in DB group');

  // Test 4: Execution resolution
  const resolvedImported = resolveCurrentAnalysisSource(
    { schema: 'imported', name: 'datapilot_full_demo_dataset' },
    sourceOptions
  );
  recordTest('4. Resolves imported table to canonical source option', Boolean(resolvedImported && resolvedImported.displayName === 'customer_Demo_Dataset'), `Got: ${resolvedImported?.displayName}`);
  recordTest('4. Execution tableName remains stable physical name', resolvedImported?.tableName === 'datapilot_full_demo_dataset', `Got: ${resolvedImported?.tableName}`);

  const resolvedDb = resolveCurrentAnalysisSource(
    { schema: 'main', name: 'orders' },
    sourceOptions
  );
  recordTest('5. Resolves live database table to DB source option', Boolean(resolvedDb && resolvedDb.displayName === 'main.orders'), `Got: ${resolvedDb?.displayName}`);
  recordTest('5. Database execution tableName remains "orders"', resolvedDb?.tableName === 'orders', `Got: ${resolvedDb?.tableName}`);

  // Test 5: Dynamic Renaming
  const renamedImportedDatasets = mockImportedDatasets.map(ds =>
    ds.datasetId === 'ds_cust_101' ? { ...ds, name: 'Renamed_Customer_V2' } : ds
  );
  const refreshedOptions = buildAnalysisSourceOptions(mockDatabaseTables, renamedImportedDatasets, 'sqlite');
  const refreshedImported = refreshedOptions.find(s => s.datasetId === 'ds_cust_101');
  recordTest('6. Renamed dataset immediately updates displayName', refreshedImported?.displayName === 'Renamed_Customer_V2', `Got: ${refreshedImported?.displayName}`);
  recordTest('6. Renamed dataset retains stable physical tableName', refreshedImported?.tableName === 'datapilot_full_demo_dataset', `Got: ${refreshedImported?.tableName}`);

  // Test 6: Dynamic Deletion
  const remainingDatasets = mockImportedDatasets.filter(ds => ds.datasetId !== 'ds_prod_102');
  const postDeleteTables = mockDatabaseTables.filter(t => t.name !== 'datapilot_full_demo_dataset_1');
  const postDeleteOptions = buildAnalysisSourceOptions(postDeleteTables, remainingDatasets, 'sqlite');
  const hasDeletedProd = postDeleteOptions.some(s => s.datasetId === 'ds_prod_102' || s.tableName === 'datapilot_full_demo_dataset_1');
  recordTest('7. Deleted dataset is immediately removed from selector without stale entry', !hasDeletedProd, 'Deleted dataset was still present in options');

  // Test 7: Database Connect / Disconnect
  const disconnectedTables = postDeleteTables.filter(t => t.schema === 'imported');
  const disconnectedOptions = buildAnalysisSourceOptions(disconnectedTables, remainingDatasets, 'sqlite');
  const disconnectedDbOpts = disconnectedOptions.filter(s => s.sourceType === 'database');
  recordTest('8. Disconnecting database clears DB tables from options while keeping imported datasets', disconnectedDbOpts.length === 0, `Expected 0 DB options, got ${disconnectedDbOpts.length}`);
  recordTest('8. Imported datasets remain available when database disconnected', disconnectedOptions.filter(s => s.sourceType === 'imported').length === 4, 'Imported datasets were lost on DB disconnect');

  console.log('--- ALL ANALYSIS TOOLKIT DATA SOURCE SELECTOR TESTS COMPLETED ---');
  return results;
}

if (process.argv[1]?.includes('testAnalysisToolkitDataSourceSelector')) {
  runAnalysisToolkitDataSourceSelectorTests().catch(err => {
    console.error('Test execution failed:', err);
    process.exit(1);
  });
}
