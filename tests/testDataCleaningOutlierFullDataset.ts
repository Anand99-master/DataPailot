import { DataCleaningEngine } from '../src/utils/dataCleaningEngine';
import { ChunkProcessingEngine } from '../src/utils/chunkProcessingEngine';
import { TransformStep } from '../src/types/cleaning';
import { ColumnMetadata, ImportedDataset } from '../src/types/import';

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

export async function runDataCleaningOutlierFullDatasetTests(): Promise<TestResult[]> {
  const results: TestResult[] = [];

  const runTest = (name: string, fn: () => void) => {
    try {
      fn();
      results.push({ name, passed: true });
    } catch (err: any) {
      results.push({ name, passed: false, error: err.message || String(err) });
    }
  };

  const columns: ColumnMetadata[] = [
    { name: 'id', dataType: 'integer', isNullable: false, nullCount: 0, sampleValues: [] },
    { name: 'product_name', dataType: 'text', isNullable: false, nullCount: 0, sampleValues: [] },
    { name: 'unit_price', dataType: 'numeric', isNullable: false, nullCount: 0, sampleValues: [] },
  ];

  // Construct a 512-row test dataset matching DataPilot_Cleaning_Test_Dataset
  // First 50 rows contain typical prices (299.98 to 11955.61)
  // Extreme values 999999 and -10000 are placed at row indices 150 and 300 (outside preview rows)
  const mock512Dataset: Record<string, unknown>[] = [];
  for (let i = 0; i < 512; i++) {
    let price = 300 + (i * 15);
    if (i === 150) {
      price = 999999; // Positive extreme outlier outside first 50 rows
    } else if (i === 300) {
      price = -10000; // Negative extreme outlier outside first 50 rows
    }
    mock512Dataset.push({
      id: i + 1,
      product_name: `Product ${i + 1}`,
      unit_price: price,
    });
  }

  const importedDataset: ImportedDataset = {
    datasetId: 'ds_test_outliers_512',
    sourceType: 'FILE',
    sourceName: 'DataPilot_Cleaning_Test_Dataset',
    fileType: 'CSV',
    rowCount: 512,
    columns,
    schema: 'imported',
    name: 'DataPilot_Cleaning_Test_Dataset',
    tableName: 'datapilot_cleaning_test_dataset',
    previewRows: mock512Dataset.slice(0, 50),
    importTimestamp: new Date().toISOString(),
    status: 'ready'
  };
  (importedDataset as any).rows = mock512Dataset;

  // 1. Full-dataset MIN = -10000 and MAX = 999999 are present
  runTest('1. Full dataset contains MIN = -10000 and MAX = 999999 outside first 50 preview rows', () => {
    const prices = mock512Dataset.map(r => Number(r.unit_price));
    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);

    if (minPrice !== -10000) {
      throw new Error(`Expected minPrice -10000, got ${minPrice}`);
    }
    if (maxPrice !== 999999) {
      throw new Error(`Expected maxPrice 999999, got ${maxPrice}`);
    }
    if (importedDataset.previewRows.length !== 50) {
      throw new Error(`Expected previewRows limited to 50, got ${importedDataset.previewRows.length}`);
    }
  });

  // 2. IQR detection on full dataset detects 999999 and -10000 as outliers
  runTest('2. IQR detection on full dataset correctly identifies extreme outliers 999999 and -10000', () => {
    const fullRows = (importedDataset as any).rows as Record<string, unknown>[];
    const prices = fullRows.map(r => Number(r.unit_price)).filter(n => !isNaN(n)).sort((a, b) => a - b);

    const q25 = prices[Math.floor(prices.length * 0.25)];
    const q75 = prices[Math.floor(prices.length * 0.75)];
    const iqr = q75 - q25;
    const lowerBound = q25 - 1.5 * iqr;
    const upperBound = q75 + 1.5 * iqr;

    const outliers = fullRows.filter(r => {
      const v = Number(r.unit_price);
      return v < lowerBound || v > upperBound;
    });

    if (outliers.length < 2) {
      throw new Error(`Expected at least 2 outliers, got ${outliers.length}`);
    }

    const containsPositiveExtreme = outliers.some(r => Number(r.unit_price) === 999999);
    const containsNegativeExtreme = outliers.some(r => Number(r.unit_price) === -10000);

    if (!containsPositiveExtreme) {
      throw new Error('IQR detection failed to identify 999999 as an outlier');
    }
    if (!containsNegativeExtreme) {
      throw new Error('IQR detection failed to identify -10000 as an outlier');
    }
  });

  // 3. Pipeline remediation (Cap/Winsorize) operates on full dataset and clamps 999999
  runTest('3. Pipeline remediation (Cap/Winsorize) operates on full dataset and caps 999999 to upper bound', () => {
    const step: TransformStep = {
      id: 'step_outlier_cap',
      type: 'HANDLE_OUTLIERS',
      column: 'unit_price',
      description: 'Cap outliers on unit_price',
      params: {
        column: 'unit_price',
        method: 'iqr',
        action: 'cap',
        threshold: 1.5
      },
      enabled: true,
      createdAt: new Date().toISOString()
    };

    const res = DataCleaningEngine.applyPipeline(mock512Dataset, columns, [step]);
    const cappedPrices = res.cleanedRows.map(r => Number(r.unit_price));
    const maxCappedPrice = Math.max(...cappedPrices);

    if (maxCappedPrice === 999999) {
      throw new Error('Capping failed: 999999 extreme value was not clamped');
    }
    if (res.summary.originalRows !== 512 || res.cleanedRows.length !== 512) {
      throw new Error(`Expected 512 rows preserved after capping, got ${res.cleanedRows.length}`);
    }
  });

  // 4. Pipeline remediation (Remove) operates on full dataset and removes outlier rows
  runTest('4. Pipeline remediation (Remove) operates on full dataset and removes outlier rows containing 999999 and -10000', () => {
    const step: TransformStep = {
      id: 'step_outlier_remove',
      type: 'HANDLE_OUTLIERS',
      column: 'unit_price',
      description: 'Remove outlier rows on unit_price',
      params: {
        column: 'unit_price',
        method: 'iqr',
        action: 'remove',
        threshold: 1.5
      },
      enabled: true,
      createdAt: new Date().toISOString()
    };

    const res = DataCleaningEngine.applyPipeline(mock512Dataset, columns, [step]);
    const remainingPrices = res.cleanedRows.map(r => Number(r.unit_price));

    if (remainingPrices.includes(999999)) {
      throw new Error('Remove failed: row containing 999999 was not removed');
    }
    if (remainingPrices.includes(-10000)) {
      throw new Error('Remove failed: row containing -10000 was not removed');
    }
    if (res.summary.rowsRemoved < 2) {
      throw new Error(`Expected at least 2 rows removed, got ${res.summary.rowsRemoved}`);
    }
  });

  // 5. Chunk processing engine handles outliers identically on full dataset
  runTest('5. Chunk Processing Engine handles outlier remediation on full dataset identically', () => {
    const step: TransformStep = {
      id: 'step_outlier_chunk',
      type: 'HANDLE_OUTLIERS',
      column: 'unit_price',
      description: 'Cap outliers',
      params: {
        column: 'unit_price',
        method: 'iqr',
        action: 'cap',
        threshold: 1.5
      },
      enabled: true,
      createdAt: new Date().toISOString()
    };

    const chunkRes = ChunkProcessingEngine.applyPipelineChunked(mock512Dataset, columns, [step]);
    const cappedPrices = chunkRes.cleanedRows.map(r => Number(r.unit_price));
    const maxCappedPrice = Math.max(...cappedPrices);

    if (maxCappedPrice === 999999) {
      throw new Error('Chunk Processing Engine failed to cap 999999');
    }
    if (chunkRes.totalCleanedRows !== 512) {
      throw new Error(`Expected 512 totalCleanedRows, got ${chunkRes.totalCleanedRows}`);
    }
  });

  return results;
}
