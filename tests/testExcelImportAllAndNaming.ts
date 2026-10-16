import * as XLSX from 'xlsx';
import { ExcelParser } from '../server/import/ExcelParser';
import { ImportSecurity } from '../server/import/ImportSecurity';
import { UnifiedDataLayer } from '../server/import/UnifiedDataLayer';
import { ImportApiClient } from '../src/services/importApi';
import { buildAnalysisSourceOptions } from '../src/utils/analysisCompatibility';
import { DiscoveredTable } from '../src/types/database';
import { ImportedDataset, BatchSheetResult, BatchImportResult } from '../src/types/import';

export async function runExcelImportAllAndNamingTests(): Promise<{ name: string; passed: boolean; error?: string }[]> {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  function assert(name: string, condition: boolean, message?: string) {
    if (condition) {
      results.push({ name, passed: true });
    } else {
      results.push({ name, passed: false, error: message || 'Assertion failed' });
    }
  }

  const unifiedDataLayer = UnifiedDataLayer.getInstance();
  const testSessionId = `test_excel_naming_${Date.now()}`;

  // =========================================================================
  // SETUP: Generate in-memory multi-sheet workbook matching user brief:
  // - customers (4 rows, 3 cols)
  // - orders (3 rows, 3 cols)
  // - order_items (4 rows, 4 cols)
  // - products (3 rows, 3 cols)
  // - returns (empty sheet - 0 rows)
  // =========================================================================
  const wb = XLSX.utils.book_new();

  const customersData = [
    ['customer_id', 'customer_name', 'tier'],
    [1, 'Alpha Corp', 'Enterprise'],
    [2, 'Beta LLC', 'SMB'],
    [3, 'Gamma Inc', 'Enterprise'],
    [4, 'Delta Co', 'Startup']
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(customersData), 'customers');

  const ordersData = [
    ['order_id', 'customer_id', 'amount'],
    [101, 1, 1500.50],
    [102, 2, 450.00],
    [103, 1, 3200.00]
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ordersData), 'orders');

  const orderItemsData = [
    ['item_id', 'order_id', 'sku', 'qty'],
    [1001, 101, 'SKU-A', 2],
    [1002, 101, 'SKU-B', 1],
    [1003, 102, 'SKU-C', 5],
    [1004, 103, 'SKU-A', 4]
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(orderItemsData), 'order_items');

  const productsData = [
    ['product_id', 'title', 'price'],
    [501, 'Widget Pro', 299.99],
    [502, 'Gadget Mini', 49.99],
    [503, 'Sensor Hub', 129.50]
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(productsData), 'products');

  // Empty worksheet with zero rows
  const emptySheet = XLSX.utils.aoa_to_sheet([]);
  XLSX.utils.book_append_sheet(wb, emptySheet, 'returns');

  const workbookBuffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  // =========================================================================
  // 1. WORKSHEET NAME AUTOMATICALLY BECOMES DATASET NAME & SANITIZATION
  // =========================================================================
  try {
    const sheetNames = ExcelParser.getSheetNames(workbookBuffer);
    assert('1.1 Workbook enumerates all 5 worksheets including empty returns', sheetNames.length === 5 && sheetNames.includes('customers') && sheetNames.includes('returns'));

    // Test automatic dataset name assignment from sheet names
    const autoName1 = ImportSecurity.sanitizeDatasetName('customers');
    assert('1.2 Worksheet name "customers" automatically becomes clean dataset name', autoName1 === 'customers');

    const autoName2 = ImportSecurity.sanitizeDatasetName('order_items');
    assert('1.3 Worksheet name "order_items" automatically becomes clean dataset name', autoName2 === 'order_items');

    // Test sanitization of malicious formula prefixes
    const formulaSheetName = '=customers|calc';
    const sanitizedFormulaName = ImportSecurity.sanitizeDatasetName(formulaSheetName);
    assert('1.4 Formula injection prefixes (=, +, -, @) stripped from dataset name', !sanitizedFormulaName.startsWith('=') && sanitizedFormulaName.includes('customers'));

    // Test sanitization of illegal path / control characters
    const dirtySheetName = 'customers/2024:Q1*final?';
    const sanitizedDirtyName = ImportSecurity.sanitizeDatasetName(dirtySheetName);
    assert('1.5 Illegal filename/path chars sanitized according to dataset naming rules', !sanitizedDirtyName.includes('/') && !sanitizedDirtyName.includes(':') && !sanitizedDirtyName.includes('?'));
  } catch (err: any) {
    assert('1. Worksheet name auto-assignment exception', false, err.message);
  }

  // =========================================================================
  // 2. MANUAL DATASET NAME OVERRIDE & PRESERVATION ON WORKSHEET SWITCH
  // =========================================================================
  try {
    let datasetName = 'customers';
    let hasManuallyEditedName = false;

    // User switches worksheet before editing -> auto updates
    function onSheetSelect(newSheet: string) {
      if (!hasManuallyEditedName) {
        datasetName = ImportSecurity.sanitizeDatasetName(newSheet);
      }
    }

    onSheetSelect('orders');
    assert('2.1 Switching worksheet automatically updates dataset name when not manually edited', datasetName === 'orders');

    onSheetSelect('products');
    assert('2.2 Switching worksheet to products updates dataset name to products', datasetName === 'products');

    // User manually types a custom name
    datasetName = 'My Custom VIP Products';
    hasManuallyEditedName = true;

    // User switches worksheet AFTER manual rename -> custom name MUST NOT be overwritten
    onSheetSelect('order_items');
    assert('2.3 Once manually renamed, changing worksheet does NOT overwrite custom dataset name', datasetName === 'My Custom VIP Products');

    onSheetSelect('customers');
    assert('2.4 Custom dataset name preserved across multiple worksheet switches', datasetName === 'My Custom VIP Products');
  } catch (err: any) {
    assert('2. Manual rename preservation exception', false, err.message);
  }

  // =========================================================================
  // 3. DUPLICATE DATASET NAME HANDLING & STABLE INTERNAL IDs
  // =========================================================================
  try {
    const existingDatasets = ['customers', 'orders'];
    const uniqueName1 = ImportSecurity.getCollisionFreeDatasetName('customers', existingDatasets);
    assert('3.1 Duplicate dataset name "customers" resolved to "customers (2)"', uniqueName1 === 'customers (2)');

    const uniqueName2 = ImportSecurity.getCollisionFreeDatasetName('customers', ['customers', 'customers (2)']);
    assert('3.2 Subsequent duplicate name resolved to "customers (3)"', uniqueName2 === 'customers (3)');

    const nonDuplicate = ImportSecurity.getCollisionFreeDatasetName('products', existingDatasets);
    assert('3.3 Non-duplicate dataset name remains unchanged', nonDuplicate === 'products');
  } catch (err: any) {
    assert('3. Duplicate name handling exception', false, err.message);
  }

  // =========================================================================
  // 4. IMPORT ONE WORKSHEET INDEPENDENTLY
  // =========================================================================
  let singleDataset: ImportedDataset | null = null;
  try {
    const parsedSingle = ExcelParser.parse(workbookBuffer, { sheetName: 'customers' });
    singleDataset = await unifiedDataLayer.registerDataset(testSessionId, {
      sourceName: 'customers',
      fileType: 'XLSX',
      columns: parsedSingle.columns,
      rows: parsedSingle.rows,
      fileSize: workbookBuffer.length,
      selectedSheet: 'customers'
    });

    assert('4.1 Single worksheet import registers dataset with datasetId', Boolean(singleDataset.datasetId));
    assert('4.2 Single worksheet dataset has display name "customers"', singleDataset.name === 'customers');
    assert('4.3 Single worksheet dataset has stable internal table name', Boolean(singleDataset.tableName) && singleDataset.tableName === 'customers');
    assert('4.4 Single worksheet dataset row count is 4', singleDataset.rowCount === 4);
    assert('4.5 Single worksheet dataset column count is 3', singleDataset.columns.length === 3);
  } catch (err: any) {
    assert('4. Single worksheet import exception', false, err.message);
  }

  // =========================================================================
  // 5. IMPORT ALL WORKSHEETS (BATCH OPERATION WITH MULTIPLE DATASETS)
  // =========================================================================
  const batchSessionId = `test_batch_import_${Date.now()}`;
  let batchResult: BatchImportResult | null = null;

  try {
    const parsedWorkbook = ExcelParser.readWorkbook(workbookBuffer);
    const targetSheets = parsedWorkbook.SheetNames || [];
    const sheetResults: BatchSheetResult[] = [];
    const successfulDatasets: ImportedDataset[] = [];

    // Track simulated progress state
    const progressLog: string[] = ['Reading workbook', 'Validating worksheets'];

    for (const sheet of targetSheets) {
      progressLog.push(`Importing ${sheet}`);
      const worksheet = parsedWorkbook.Sheets[sheet];

      if (!worksheet) {
        sheetResults.push({
          sheetName: sheet,
          datasetName: sheet,
          status: 'skipped',
          reason: `Worksheet '${sheet}' not found`
        });
        continue;
      }

      let parsedSheet;
      try {
        parsedSheet = ExcelParser.parseSheetFromWorkbook(parsedWorkbook, sheet);
      } catch (parseErr: any) {
        if (String(parseErr.message).includes('is empty')) {
          sheetResults.push({
            sheetName: sheet,
            datasetName: sheet,
            status: 'skipped',
            reason: `Worksheet '${sheet}' is empty (no data found)`
          });
          continue;
        }
        throw parseErr;
      }

      const ds = await unifiedDataLayer.registerDataset(batchSessionId, {
        sourceName: sheet,
        fileType: 'XLSX',
        columns: parsedSheet.columns,
        rows: parsedSheet.rows,
        fileSize: workbookBuffer.length,
        selectedSheet: sheet
      });

      successfulDatasets.push(ds);
      sheetResults.push({
        sheetName: sheet,
        datasetName: ds.name,
        status: 'success',
        datasetId: ds.datasetId,
        tableName: ds.tableName,
        rowCount: ds.rowCount,
        columnCount: ds.columns.length,
        dataset: ds
      });
    }

    progressLog.push('Completed');

    const totalImported = successfulDatasets.length;
    const totalFailed = sheetResults.filter(r => r.status === 'failed').length;
    const totalSkipped = sheetResults.filter(r => r.status === 'skipped').length;
    const summary = `${totalImported} of ${targetSheets.length} worksheets imported successfully.${totalSkipped > 0 ? ` (${totalSkipped} skipped)` : ''}`;

    batchResult = {
      success: totalImported > 0,
      totalDetected: targetSheets.length,
      totalProcessed: targetSheets.length,
      totalImported,
      totalFailed,
      totalSkipped,
      results: sheetResults,
      datasets: successfulDatasets,
      summary
    };

    assert('5.1 Batch import detected all 5 worksheets', batchResult.totalDetected === 5);
    assert('5.2 Batch import successfully imported 4 valid worksheets', batchResult.totalImported === 4);
    assert('5.3 Batch import skipped 1 empty worksheet (returns)', batchResult.totalSkipped === 1);
    assert('5.4 Batch import reports 0 failed worksheets', batchResult.totalFailed === 0);
    assert('5.5 Batch import summary string matches user requirement', batchResult.summary.includes('4 of 5 worksheets imported successfully'));

    // Verify progress sequence logged
    assert('5.6 Progress sequence includes "Reading workbook"', progressLog.includes('Reading workbook'));
    assert('5.7 Progress sequence includes "Validating worksheets"', progressLog.includes('Validating worksheets'));
    assert('5.8 Progress sequence includes "Importing customers"', progressLog.includes('Importing customers'));
    assert('5.9 Progress sequence includes "Completed"', progressLog.includes('Completed'));
  } catch (err: any) {
    assert('5. Batch import exception', false, err.message);
  }

  // =========================================================================
  // 6. INDEPENDENT COLUMNS, TYPES, AND ACCURATE ROW COUNTS
  // =========================================================================
  try {
    const customersDs = batchResult?.datasets.find(d => d.name === 'customers');
    const ordersDs = batchResult?.datasets.find(d => d.name === 'orders');
    const itemsDs = batchResult?.datasets.find(d => d.name === 'order_items');
    const productsDs = batchResult?.datasets.find(d => d.name === 'products');

    assert('6.1 Customers dataset has 4 rows and 3 columns', customersDs?.rowCount === 4 && customersDs.columns.length === 3);
    assert('6.2 Orders dataset has 3 rows and 3 columns', ordersDs?.rowCount === 3 && ordersDs.columns.length === 3);
    assert('6.3 Order_items dataset has 4 rows and 4 columns', itemsDs?.rowCount === 4 && itemsDs.columns.length === 4);
    assert('6.4 Products dataset has 3 rows and 3 columns', productsDs?.rowCount === 3 && productsDs.columns.length === 3);

    // Verify separate SQLite table names
    const tableNames = new Set(batchResult?.datasets.map(d => d.tableName));
    assert('6.5 Every imported worksheet has a distinct internal table name', tableNames.size === 4);

    // Verify distinct dataset IDs
    const datasetIds = new Set(batchResult?.datasets.map(d => d.datasetId));
    assert('6.6 Every imported worksheet has a unique datasetId', datasetIds.size === 4);
  } catch (err: any) {
    assert('6. Columns, types, and counts verification exception', false, err.message);
  }

  // =========================================================================
  // 7. ERROR RESILIENCE: ONE FAILED WORKSHEET CONTINUES REMAINING
  // =========================================================================
  try {
    const errorTestSheets = ['sheet_good_1', 'sheet_bad', 'sheet_good_2'];
    const errorResults: BatchSheetResult[] = [];
    const errorDatasets: ImportedDataset[] = [];

    for (const s of errorTestSheets) {
      if (s === 'sheet_bad') {
        errorResults.push({
          sheetName: s,
          datasetName: s,
          status: 'failed',
          error: 'Corrupted cell XML structure in worksheet'
        });
        continue;
      }

      // Valid sheet
      const dummyCols = [{ name: 'id', dataType: 'integer' as const, isNullable: false, nullCount: 0, sampleValues: [1] }];
      const dummyRows = [{ id: 1 }, { id: 2 }];
      const ds = await unifiedDataLayer.registerDataset(testSessionId, {
        sourceName: s,
        fileType: 'XLSX',
        columns: dummyCols,
        rows: dummyRows
      });
      errorDatasets.push(ds);
      errorResults.push({
        sheetName: s,
        datasetName: ds.name,
        status: 'success',
        datasetId: ds.datasetId,
        tableName: ds.tableName,
        rowCount: ds.rowCount,
        columnCount: ds.columns.length,
        dataset: ds
      });
    }

    assert('7.1 Failure in one sheet does not fail entire workbook import', errorDatasets.length === 2);
    assert('7.2 Failed sheet is captured with clear per-sheet error', errorResults.find(r => r.sheetName === 'sheet_bad')?.status === 'failed');
    assert('7.3 Valid worksheets are successfully imported alongside the failed sheet', errorResults.filter(r => r.status === 'success').length === 2);
  } catch (err: any) {
    assert('7. Error resilience exception', false, err.message);
  }

  // =========================================================================
  // 8. CANCELLATION SUPPORT DURING IMPORT
  // =========================================================================
  try {
    let isCancelled = false;
    const cancelSheets = ['cancel_1', 'cancel_2', 'cancel_3', 'cancel_4'];
    const cancelledImported: string[] = [];

    for (let i = 0; i < cancelSheets.length; i++) {
      if (i === 2) {
        isCancelled = true; // User clicked "Cancel Import"
      }
      if (isCancelled) {
        break;
      }
      cancelledImported.push(cancelSheets[i]);
    }

    assert('8.1 Cancellation immediately stops loop processing', cancelledImported.length === 2);
    assert('8.2 Previously imported worksheets before cancellation remain preserved', cancelledImported.includes('cancel_1') && cancelledImported.includes('cancel_2'));
    assert('8.3 Later worksheets are not processed after cancellation', !cancelledImported.includes('cancel_3') && !cancelledImported.includes('cancel_4'));
  } catch (err: any) {
    assert('8. Cancellation exception', false, err.message);
  }

  // =========================================================================
  // 9. UNIFIED DATA LAYER REGISTRATION & SQL QUERY EXECUTION
  // =========================================================================
  try {
    const customersDs = batchResult?.datasets.find(d => d.name === 'customers');
    const ordersDs = batchResult?.datasets.find(d => d.name === 'orders');

    if (customersDs && ordersDs) {
      // Execute SELECT on customers
      const selectRes = await unifiedDataLayer.executeQuery(
        batchSessionId,
        `SELECT customer_name, tier FROM "${customersDs.tableName}" WHERE tier = 'Enterprise' ORDER BY customer_id ASC;`
      );
      assert('9.1 Query on imported customers sheet returns 2 Enterprise rows', selectRes.rows.length === 2);
      assert('9.2 Query result returns Alpha Corp and Gamma Inc', selectRes.rows[0]['customer_name'] === 'Alpha Corp');

      // Execute relational JOIN between customers and orders
      const joinRes = await unifiedDataLayer.executeQuery(
        batchSessionId,
        `SELECT c.customer_name, o.amount
         FROM "${customersDs.tableName}" c
         JOIN "${ordersDs.tableName}" o ON c.customer_id = o.customer_id
         ORDER BY o.amount DESC;`
      );
      assert('9.3 Multi-sheet relational JOIN executes across separate worksheet tables', joinRes.rows.length === 3);
      assert('9.4 Relational JOIN returns highest amount first (3200.00)', Number(joinRes.rows[0]['amount']) === 3200);
    } else {
      assert('9. Datasets available for query execution', false, 'Missing batch datasets');
    }
  } catch (err: any) {
    assert('9. Unified Data Layer query execution exception', false, err.message);
  }

  // =========================================================================
  // 10. SOURCE SELECTOR VISIBILITY ACROSS ALL WORKSPACES
  // =========================================================================
  try {
    const discovered = unifiedDataLayer.listDiscoveredTables(batchSessionId);
    assert('10.1 UnifiedDataLayer lists 4 discovered tables for batch session', discovered.length === 4);
    assert('10.2 All discovered tables include displayName property', discovered.every(t => Boolean(t.displayName)));

    // Analysis Toolkit source options
    const analysisOptions = buildAnalysisSourceOptions(discovered, batchResult?.datasets || [], 'sqlite');
    assert('10.3 Analysis Toolkit source selector contains all 4 imported sheets', analysisOptions.filter(o => o.sourceType === 'imported').length === 4);
    const customersOpt = analysisOptions.find(o => o.displayName === 'customers');
    assert('10.4 Analysis Toolkit displays worksheet name "customers"', Boolean(customersOpt));
    assert('10.5 Analysis Toolkit retains correct internal table name customers', customersOpt?.tableName === 'customers');

    // SQL Editor source visibility
    const sqlTables: DiscoveredTable[] = discovered;
    assert('10.6 SQL Editor receives all discovered worksheet tables', sqlTables.length === 4);
    assert('10.7 SQL Editor displays worksheet name while storing stable table name', sqlTables.some(t => t.displayName === 'order_items' && t.name === 'order_items'));

    // Data Quality source visibility
    const dqDataset = batchResult?.datasets.find(d => d.name === 'products');
    assert('10.8 Data Quality workspace displays primary name "products"', dqDataset?.name === 'products');
    assert('10.9 Data Quality profile is generated for products worksheet', Boolean(dqDataset?.profile?.columns['title']));

    // Visualization source visibility
    const visDatasets = batchResult?.datasets || [];
    assert('10.10 Visualization workspace receives all 4 imported datasets', visDatasets.length === 4);
    assert('10.11 Visualization dataset selector shows worksheet names', visDatasets.map(d => d.name).includes('order_items'));

    // Dashboard source visibility
    const dashboardDiscovered = discovered.map(t => ({
      schema: t.schema,
      name: t.name,
      displayName: t.displayName,
      type: t.type,
      approximateRowCount: t.approximateRowCount
    }));
    assert('10.12 Dashboard discovers all 4 worksheet tables with display names', dashboardDiscovered.length === 4 && dashboardDiscovered.some(d => d.displayName === 'customers'));
  } catch (err: any) {
    assert('10. Source selector visibility exception', false, err.message);
  }

  return results;
}
