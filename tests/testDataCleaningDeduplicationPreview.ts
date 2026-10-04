import { DataCleaningEngine } from '../src/utils/dataCleaningEngine';
import { ChunkProcessingEngine } from '../src/utils/chunkProcessingEngine';
import { TransformStep } from '../src/types/cleaning';
import { ColumnMetadata } from '../src/types/import';

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

export async function runDataCleaningDeduplicationPreviewTests(): Promise<TestResult[]> {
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
    { name: 'customer_name', dataType: 'text', isNullable: false, nullCount: 0, sampleValues: [] },
    { name: 'email', dataType: 'text', isNullable: false, nullCount: 0, sampleValues: [] },
    { name: 'city', dataType: 'text', isNullable: true, nullCount: 0, sampleValues: [] },
  ];

  // Construct a test dataset of 512 rows with exactly 82 unique (customer_name, email) combinations (430 duplicate rows)
  const synthetic512Dataset: Record<string, unknown>[] = [];
  for (let i = 0; i < 512; i++) {
    // Unique key modulo 82 => exactly 82 unique combinations across 512 rows
    const uniqueGroup = i % 82;
    synthetic512Dataset.push({
      id: i + 1,
      customer_name: `Customer ${uniqueGroup}`,
      email: `customer${uniqueGroup}@example.com`,
      city: `City ${uniqueGroup}`,
    });
  }

  // 1. 512 rows + 430 detected duplicates => 82 cleaned rows
  runTest('1. 512 rows + 430 duplicates yields exactly 82 cleaned rows', () => {
    const step: TransformStep = {
      id: 'step_dedup_1',
      type: 'REMOVE_DUPLICATES',
      description: 'Remove duplicate rows on customer_name and email',
      params: {
        columns: ['customer_name', 'email'],
        keep: 'first'
      },
      enabled: true,
      createdAt: new Date().toISOString()
    };

    const res = DataCleaningEngine.applyPipeline(synthetic512Dataset, columns, [step]);
    if (res.cleanedRows.length !== 82) {
      throw new Error(`Expected 82 cleaned rows, got ${res.cleanedRows.length}`);
    }
    if (res.summary.rowsRemoved !== 430) {
      throw new Error(`Expected 430 rowsRemoved, got ${res.summary.rowsRemoved}`);
    }
  });

  // 2. Deduplication does not modify cell values
  runTest('2. Deduplication does not modify cell values in retained rows', () => {
    const step: TransformStep = {
      id: 'step_dedup_2',
      type: 'REMOVE_DUPLICATES',
      description: 'Remove duplicate rows',
      params: {
        columns: ['customer_name', 'email'],
        keep: 'first'
      },
      enabled: true,
      createdAt: new Date().toISOString()
    };

    const res = DataCleaningEngine.applyPipeline(synthetic512Dataset, columns, [step]);
    for (const row of res.cleanedRows) {
      const origId = (row.id as number) - 1;
      const originalRow = synthetic512Dataset[origId];
      if (row.customer_name !== originalRow.customer_name || row.email !== originalRow.email || row.city !== originalRow.city) {
        throw new Error(`Row values modified for ID ${row.id}`);
      }
    }
  });

  // 3. Modified cells = 0 for dedup-only operation
  runTest('3. Modified cells count is 0 for deduplication-only pipeline', () => {
    const step: TransformStep = {
      id: 'step_dedup_3',
      type: 'REMOVE_DUPLICATES',
      description: 'Remove duplicates',
      params: {
        columns: ['customer_name', 'email'],
        keep: 'first'
      },
      enabled: true,
      createdAt: new Date().toISOString()
    };

    const res = DataCleaningEngine.applyPipeline(synthetic512Dataset, columns, [step]);
    if (res.changedCells.length !== 0) {
      throw new Error(`Expected 0 changedCells, got ${res.changedCells.length}`);
    }
    if (res.summary.rowsModified !== 0) {
      throw new Error(`Expected 0 rowsModified, got ${res.summary.rowsModified}`);
    }

    const chunkRes = ChunkProcessingEngine.applyPipelineChunked(synthetic512Dataset, columns, [step]);
    if (chunkRes.changedCells.length !== 0) {
      throw new Error(`Expected 0 changedCells in chunk processing, got ${chunkRes.changedCells.length}`);
    }
    if (chunkRes.summary.rowsModified !== 0) {
      throw new Error(`Expected 0 rowsModified in chunk processing, got ${chunkRes.summary.rowsModified}`);
    }
  });

  // 4. Preview and duplicate estimator use identical matching logic
  runTest('4. Estimator and preview engine produce identical row counts', () => {
    const targetCols = ['customer_name', 'email'];
    const seen = new Map<string, number>();
    const dupIndices: number[] = [];

    synthetic512Dataset.forEach((r, idx) => {
      const key = targetCols.map(c => String(r[c] ?? '__NULL__')).join('|~|');
      if (seen.has(key)) {
        dupIndices.push(idx);
      } else {
        seen.set(key, idx);
      }
    });

    const estimatedDups = dupIndices.length; // 430

    const step: TransformStep = {
      id: 'step_dedup_4',
      type: 'REMOVE_DUPLICATES',
      description: 'Deduplicate',
      params: { columns: targetCols, keep: 'first' },
      enabled: true,
      createdAt: new Date().toISOString()
    };

    const res = DataCleaningEngine.applyPipeline(synthetic512Dataset, columns, [step]);
    if (res.summary.rowsRemoved !== estimatedDups) {
      throw new Error(`Estimator (${estimatedDups}) does not match preview rowsRemoved (${res.summary.rowsRemoved})`);
    }
  });

  // 5. Keep First occurrence behavior
  runTest('5. Keep First occurrence retains earliest row occurrence', () => {
    const testRows = [
      { id: 1, customer_name: 'Alice', email: 'alice@test.com', version: 1 },
      { id: 2, customer_name: 'Alice', email: 'alice@test.com', version: 2 },
      { id: 3, customer_name: 'Bob', email: 'bob@test.com', version: 1 },
    ];

    const step: TransformStep = {
      id: 'step_dedup_first',
      type: 'REMOVE_DUPLICATES',
      description: 'Keep first',
      params: { columns: ['customer_name', 'email'], keep: 'first' },
      enabled: true,
      createdAt: new Date().toISOString()
    };

    const res = DataCleaningEngine.applyPipeline(testRows, columns, [step]);
    if (res.cleanedRows.length !== 2) throw new Error(`Expected 2 rows, got ${res.cleanedRows.length}`);
    if (res.cleanedRows[0].version !== 1) throw new Error(`Expected version 1 kept, got ${res.cleanedRows[0].version}`);
  });

  // 6. Keep Last occurrence behavior
  runTest('6. Keep Last occurrence retains latest row occurrence', () => {
    const testRows = [
      { id: 1, customer_name: 'Alice', email: 'alice@test.com', version: 1 },
      { id: 2, customer_name: 'Alice', email: 'alice@test.com', version: 2 },
      { id: 3, customer_name: 'Bob', email: 'bob@test.com', version: 1 },
    ];

    const step: TransformStep = {
      id: 'step_dedup_last',
      type: 'REMOVE_DUPLICATES',
      description: 'Keep last',
      params: { columns: ['customer_name', 'email'], keep: 'last' },
      enabled: true,
      createdAt: new Date().toISOString()
    };

    const res = DataCleaningEngine.applyPipeline(testRows, columns, [step]);
    if (res.cleanedRows.length !== 2) throw new Error(`Expected 2 rows, got ${res.cleanedRows.length}`);
    if (res.cleanedRows[0].version !== 2) throw new Error(`Expected version 2 kept for Alice, got ${res.cleanedRows[0].version}`);
  });

  // 7. Original dataset remains unchanged
  runTest('7. Original dataset array and row objects remain completely unchanged', () => {
    const snapshotBefore = JSON.stringify(synthetic512Dataset);
    const step: TransformStep = {
      id: 'step_dedup_immutability',
      type: 'REMOVE_DUPLICATES',
      description: 'Remove duplicates',
      params: { columns: ['customer_name', 'email'], keep: 'first' },
      enabled: true,
      createdAt: new Date().toISOString()
    };

    DataCleaningEngine.applyPipeline(synthetic512Dataset, columns, [step]);
    const snapshotAfter = JSON.stringify(synthetic512Dataset);

    if (snapshotBefore !== snapshotAfter) {
      throw new Error('Original dataset was mutated during deduplication pipeline execution');
    }
  });

  return results;
}
