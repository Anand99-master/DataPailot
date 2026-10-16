import crypto from 'crypto';
import { DatabaseSync } from 'node:sqlite';
import * as XLSX from 'xlsx';
import {
  ImportedDataset,
  ColumnMetadata,
  DataPreview,
  DataProfile,
  OperationSupportStatus,
  ExportFormat
} from '../../src/types/import';
import { DiscoveredTable, TableDetailsResult, TableColumnInfo, QueryResultData } from '../database/DatabaseAdapter';
import { QuerySafetyValidator } from '../database/QuerySafetyValidator';
import { SqlRepairEngine } from '../ai/SqlRepairEngine';
import { ImportSecurity } from './ImportSecurity';
import { DataProfiler } from './DataProfiler';
import { DataQualitySemanticEngine } from '../services/DataQualitySemanticEngine';
import { DataQualityService } from '../services/DataQualityService';
import { PerformanceJobManager } from '../services/PerformanceJobManager';
import { Logger } from '../utils/logger';

interface SessionDatasetStore {
  db: DatabaseSync;
  datasets: Map<string, ImportedDataset>;
  tableToDatasetMap: Map<string, string>; // tableName -> datasetId
  lastActive: number;
}

export interface PreviewOptions {
  limit?: number;
  offset?: number;
  search?: string;
  sortColumn?: string;
  sortDirection?: 'asc' | 'desc';
}

export class UnifiedDataLayer {
  private static instance: UnifiedDataLayer;
  private sessionStores = new Map<string, SessionDatasetStore>();

  private constructor() {
    // Cleanup inactive stores after 1 hour of inactivity
    const cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const [sessionId, store] of this.sessionStores.entries()) {
        if (now - store.lastActive > 60 * 60 * 1000) {
          try {
            store.db.close();
          } catch {}
          this.sessionStores.delete(sessionId);
        }
      }
    }, 10 * 60 * 1000);
    cleanupTimer.unref?.();
  }

  public static getInstance(): UnifiedDataLayer {
    if (!UnifiedDataLayer.instance) {
      UnifiedDataLayer.instance = new UnifiedDataLayer();
    }
    return UnifiedDataLayer.instance;
  }

  /**
   * Retrieves or initializes the in-memory SQLite store for a session
   */
  private getStore(sessionId: string): SessionDatasetStore {
    let store = this.sessionStores.get(sessionId);
    if (!store) {
      const db = new DatabaseSync(':memory:');
      store = {
        db,
        datasets: new Map(),
        tableToDatasetMap: new Map(),
        lastActive: Date.now()
      };
      this.sessionStores.set(sessionId, store);
    }
    store.lastActive = Date.now();
    return store;
  }

  /**
   * Imports a parsed dataset into the unified data layer
   */
  public async registerDataset(
    sessionId: string,
    params: {
      sourceName: string;
      fileType: 'CSV' | 'XLSX' | 'JSON';
      columns: ColumnMetadata[];
      rows: Record<string, unknown>[];
      fileSize?: number;
      sheets?: string[];
      selectedSheet?: string;
      workspaceId?: string;
      projectId?: string;
      sourceType?: 'FILE' | 'DATABASE';
      sourceSchema?: string;
      sourceTable?: string;
      sourceDatabaseType?: string;
      sourceConnectionId?: string;
      isDerived?: boolean;
      parentDatasetId?: string;
      cancellationToken?: { isCancelled: () => boolean };
      jobId?: string;
      onProgress?: (progress: { rowsProcessed: number; totalRows: number; percent: number }) => void;
    }
  ): Promise<ImportedDataset> {
    const startTime = Date.now();
    const store = this.getStore(sessionId);
    const datasetId = `ds_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const jobManager = PerformanceJobManager.getInstance();

    const isCancelled = () => {
      if (params?.cancellationToken?.isCancelled()) return true;
      if (params?.jobId && jobManager.isCancelled(params.jobId)) return true;
      return false;
    };

    if (isCancelled()) {
      throw new Error('Dataset import was cancelled.');
    }

    // Generate sanitized unique display name
    const rawDisplayName = params.sourceName || params.selectedSheet || 'dataset';
    const cleanDisplayName = ImportSecurity.sanitizeDatasetName(rawDisplayName);
    const existingDisplayNames = Array.from(store.datasets.values()).map(d => d.name);
    const finalDisplayName = ImportSecurity.getCollisionFreeDatasetName(cleanDisplayName, existingDisplayNames);

    // Generate unique SQL table name
    const baseTableName = ImportSecurity.toSafeSqlTableName(finalDisplayName);
    let tableName = baseTableName;
    let counter = 1;
    while (store.tableToDatasetMap.has(tableName)) {
      tableName = `${baseTableName}_${counter++}`;
    }

    // Map column types to SQLite column definitions
    const colDefs = params.columns.map(c => {
      let sqlType = 'TEXT';
      if (c.dataType === 'integer') sqlType = 'INTEGER';
      else if (c.dataType === 'numeric') sqlType = 'REAL';
      else if (c.dataType === 'boolean') sqlType = 'INTEGER';
      return `"${c.name.replace(/"/g, '""')}" ${sqlType}`;
    });

    const createSql = `CREATE TABLE "${tableName}" (${colDefs.join(', ')});`;
    store.db.exec(createSql);

    // Batch insert rows using prepared statement in chunked transactions (25,000 rows per batch)
    const totalRows = params.rows.length;
    if (totalRows > 0) {
      const colPlaceholders = params.columns.map(() => '?').join(', ');
      const quotedColNames = params.columns.map(c => `"${c.name.replace(/"/g, '""')}"`).join(', ');
      const insertSql = `INSERT INTO "${tableName}" (${quotedColNames}) VALUES (${colPlaceholders});`;
      const insertStmt = store.db.prepare(insertSql);

      const batchSize = 25000;
      let insertedCount = 0;

      while (insertedCount < totalRows) {
        if (isCancelled()) {
          // Cleanup partial table on cancellation
          try {
            store.db.exec(`DROP TABLE IF EXISTS "${tableName}";`);
          } catch {}
          throw new Error('Dataset import was cancelled by user.');
        }

        const batchEnd = Math.min(insertedCount + batchSize, totalRows);
        store.db.exec('BEGIN TRANSACTION;');
        try {
          for (let rIdx = insertedCount; rIdx < batchEnd; rIdx++) {
            const row = params.rows[rIdx];
            const values = params.columns.map(c => {
              const v = row[c.name];
              if (v === undefined || v === null) return null;
              if (c.dataType === 'boolean') return v ? 1 : 0;
              if (typeof v === 'object') return JSON.stringify(v);
              return v;
            });
            insertStmt.run(...(values as any));
          }
          store.db.exec('COMMIT;');
        } catch (err) {
          store.db.exec('ROLLBACK;');
          try {
            store.db.exec(`DROP TABLE IF EXISTS "${tableName}";`);
          } catch {}
          throw err;
        }

        insertedCount = batchEnd;

        if (params.jobId) {
          jobManager.updateProgress(params.jobId, insertedCount, {
            totalRows,
            currentStepName: `Inserted ${insertedCount.toLocaleString()} / ${totalRows.toLocaleString()} rows`
          });
        }
        if (params.onProgress) {
          params.onProgress({
            rowsProcessed: insertedCount,
            totalRows,
            percent: Math.round((insertedCount / totalRows) * 100)
          });
        }
      }
    }

    // Auto-profile dataset using sampled/exact engine and canonical DataQualityService enrichment
    let profile = DataProfiler.profile(
      datasetId,
      params.sourceName,
      params.columns,
      params.rows
    );

    // Apply canonical DataQualityService enrichment (semantic engine, business rules, explainable health score)
    try {
      profile = DataQualityService.enrichProfile(
        profile,
        params.rows.slice(0, 10000),
        params.columns
      );
    } catch (err) {
      Logger.warn('Failed to compute canonical data quality profile during dataset registration', { error: String(err) });
    }

    const previewRows = params.rows.slice(0, ImportSecurity.MAX_PREVIEW_ROWS);

    const dataset: ImportedDataset = {
      datasetId,
      workspaceId: params.workspaceId,
      projectId: params.projectId,
      sourceType: params.sourceType || 'FILE',
      sourceName: cleanDisplayName,
      fileType: params.fileType,
      rowCount: params.rows.length,
      columns: params.columns,
      schema: 'imported',
      name: finalDisplayName,
      tableName,
      previewRows,
      importTimestamp: new Date().toISOString(),
      status: 'ready',
      sheets: params.sheets,
      selectedSheet: params.selectedSheet,
      fileSize: params.fileSize,
      profile,
      sourceDatabaseType: params.sourceDatabaseType,
      sourceConnectionId: params.sourceConnectionId,
      sourceSchema: params.sourceSchema,
      sourceTable: params.sourceTable,
      isDerived: params.isDerived,
      parentDatasetId: params.parentDatasetId
    };

    store.datasets.set(datasetId, dataset);
    store.tableToDatasetMap.set(tableName, datasetId);

    const duration = Date.now() - startTime;
    jobManager.recordMetric({
      operation: 'IMPORT_DATASET',
      datasetId,
      rowCount: totalRows,
      durationMs: duration,
      rowsPerSecond: duration > 0 ? Math.round((totalRows / (duration / 1000))) : totalRows,
      strategyUsed: totalRows > 25000 ? 'Chunked Batch Insertion' : 'Direct Batch Insertion'
    });

    Logger.info('Imported dataset registered in UnifiedDataLayer', {
      sessionId,
      datasetId,
      tableName,
      rowCount: params.rows.length,
      columnCount: params.columns.length,
      durationMs: duration
    });

    return dataset;
  }

  /**
   * Lists all imported datasets for a session
   */
  public getDatasets(sessionId: string): ImportedDataset[] {
    const store = this.getStore(sessionId);
    return Array.from(store.datasets.values());
  }

  /**
   * Retrieves a single dataset by ID
   */
  public getDataset(sessionId: string, datasetId: string): ImportedDataset | null {
    const store = this.getStore(sessionId);
    return store.datasets.get(datasetId) || null;
  }

  /**
   * Retrieves a dataset by table name
   */
  public getDatasetByTableName(sessionId: string, tableName: string): ImportedDataset | null {
    const store = this.getStore(sessionId);
    const dsId = store.tableToDatasetMap.get(tableName);
    if (dsId) {
      return store.datasets.get(dsId) || null;
    }
    // Try case-insensitive lookup
    const lowerTable = tableName.toLowerCase();
    for (const [tName, dId] of store.tableToDatasetMap.entries()) {
      if (tName.toLowerCase() === lowerTable) {
        return store.datasets.get(dId) || null;
      }
    }
    return null;
  }

  /**
   * Universally finds an imported dataset by datasetId, physical tableName, or displayName
   * with fallback store search if scoped context differs slightly.
   */
  public findDataset(sessionIdOrStoreKey: string, identifier: string): ImportedDataset | null {
    if (!identifier) return null;
    const cleanId = identifier.trim();

    // 1. Direct lookup in requested store
    const store = this.getStore(sessionIdOrStoreKey);
    if (store.datasets.has(cleanId)) {
      return store.datasets.get(cleanId)!;
    }
    const byTable = this.getDatasetByTableName(sessionIdOrStoreKey, cleanId);
    if (byTable) return byTable;

    // Search by display name or lowercase matching in requested store
    const lower = cleanId.toLowerCase();
    for (const ds of store.datasets.values()) {
      if (
        ds.name === cleanId ||
        ds.tableName === cleanId ||
        ds.datasetId === cleanId ||
        ds.name.toLowerCase() === lower ||
        ds.tableName.toLowerCase() === lower ||
        ds.datasetId.toLowerCase() === lower
      ) {
        return ds;
      }
    }

    // 2. Cross-store session fallback (e.g. if storeKey is sess_123:ws_primary vs sess_123:ws_primary:proj_1 or sess_123)
    const parts = sessionIdOrStoreKey.split(':');
    const baseSessionId = parts[0];
    const targetWorkspaceId = parts.length > 1 ? parts[1] : undefined;

    for (const [sKey, sStore] of this.sessionStores.entries()) {
      if (sKey === sessionIdOrStoreKey) continue;
      const otherParts = sKey.split(':');
      const otherSessionId = otherParts[0];
      const otherWorkspaceId = otherParts.length > 1 ? otherParts[1] : undefined;

      // Must belong to the same session
      if (otherSessionId !== baseSessionId) continue;
      // If workspace is specified in both, they MUST match to maintain tenant/workspace isolation
      if (targetWorkspaceId && otherWorkspaceId && targetWorkspaceId !== otherWorkspaceId) continue;

      if (sStore.datasets.has(cleanId)) {
        return sStore.datasets.get(cleanId)!;
      }
      for (const ds of sStore.datasets.values()) {
        if (
          ds.name === cleanId ||
          ds.tableName === cleanId ||
          ds.datasetId === cleanId ||
          ds.name.toLowerCase() === lower ||
          ds.tableName.toLowerCase() === lower
        ) {
          return ds;
        }
      }
    }

    return null;
  }

  /**
   * Finds any dataset matching identifier across all sessions in memory
   */
  public findDatasetAcrossAllSessions(identifier: string): ImportedDataset | null {
    if (!identifier) return null;
    const cleanId = identifier.trim().toLowerCase();
    for (const store of this.sessionStores.values()) {
      for (const ds of store.datasets.values()) {
        const dsId = ds.datasetId.toLowerCase();
        const dsName = ds.name.toLowerCase();
        const dsTable = ds.tableName.toLowerCase();
        if (
          dsId === cleanId ||
          dsName === cleanId ||
          dsTable === cleanId ||
          dsName.includes(cleanId) ||
          cleanId.includes(dsName) ||
          dsTable.includes(cleanId) ||
          cleanId.includes(dsTable)
        ) {
          return ds;
        }
      }
    }
    return null;
  }

  /**
   * Returns all imported datasets across all active session stores
   */
  public getAllDatasetsAcrossAllSessions(): ImportedDataset[] {
    const list: ImportedDataset[] = [];
    const seenIds = new Set<string>();
    for (const store of this.sessionStores.values()) {
      for (const ds of store.datasets.values()) {
        if (!seenIds.has(ds.datasetId)) {
          seenIds.add(ds.datasetId);
          list.push(ds);
        }
      }
    }
    return list;
  }

  /**
   * Ensures the DataPilot_AI_Cleaning_Test_Dataset (310 rows, 14 columns) is available in session
   */
  public async ensureTestCleaningDataset(sessionId: string, name = 'DataPilot_AI_Cleaning_Test_Dataset'): Promise<ImportedDataset> {
    const existing = this.findDataset(sessionId, name);
    if (existing && existing.rowCount === 310 && existing.columns.length === 14) return existing;

    const columns: ColumnMetadata[] = [
      { name: 'id', dataType: 'integer', isNullable: false, nullCount: 0, sampleValues: [1, 2, 3] },
      { name: 'customer_name', dataType: 'text', isNullable: true, nullCount: 5, sampleValues: [' Alice Smith ', 'bob jones', 'CHARLIE BROWN'] },
      { name: 'age', dataType: 'integer', isNullable: true, nullCount: 8, sampleValues: [25, -5, 150, 42] },
      { name: 'email', dataType: 'text', isNullable: true, nullCount: 15, sampleValues: ['alice@example.com', 'invalid-email', null] },
      { name: 'phone', dataType: 'text', isNullable: true, nullCount: 22, sampleValues: ['+1-555-0100', '5550101', null] },
      { name: 'signup_date', dataType: 'date', isNullable: true, nullCount: 6, sampleValues: ['2023-01-15', '2023-02-30', 'invalid-date'] },
      { name: 'last_login', dataType: 'timestamp', isNullable: true, nullCount: 18, sampleValues: ['2023-05-10 14:30:00', null] },
      { name: 'total_spend', dataType: 'numeric', isNullable: true, nullCount: 12, sampleValues: [120.50, 999999.00, 45.00] },
      { name: 'discount_rate', dataType: 'numeric', isNullable: true, nullCount: 25, sampleValues: [0.05, 0.15, null] },
      { name: 'status', dataType: 'text', isNullable: true, nullCount: 4, sampleValues: ['active', 'ACTIVE', ' Active ', 'INACTIVE'] },
      { name: 'country', dataType: 'text', isNullable: true, nullCount: 7, sampleValues: ['USA', 'Canada', 'UK', null] },
      { name: 'score', dataType: 'numeric', isNullable: true, nullCount: 10, sampleValues: [85.5, 92.0, -10.0] },
      { name: 'rating', dataType: 'integer', isNullable: true, nullCount: 14, sampleValues: [1, 5, 3] },
      { name: 'notes', dataType: 'text', isNullable: true, nullCount: 45, sampleValues: ['VIP customer', '', null] }
    ];

    const rows: Record<string, unknown>[] = [];
    for (let i = 1; i <= 300; i++) {
      rows.push({
        id: i,
        customer_name: i % 10 === 0 ? ` customer_${i} ` : (i % 5 === 0 ? `CUSTOMER_${i}` : `customer_${i}`),
        age: i === 13 ? -5 : (i === 42 ? 150 : 20 + (i % 60)),
        email: i % 20 === 0 ? null : (i % 15 === 0 ? 'invalid-email-format' : `user${i}@example.com`),
        phone: i % 14 === 0 ? null : `+1-555-01${String(i).padStart(2, '0')}`,
        signup_date: i === 28 ? '2023-02-30' : (i === 77 ? 'invalid-date' : `2023-${String(1 + (i % 12)).padStart(2, '0')}-15`),
        last_login: i % 17 === 0 ? null : `2023-${String(1 + (i % 12)).padStart(2, '0')}-20 10:00:00`,
        total_spend: i === 99 ? 999999.00 : (i % 25 === 0 ? null : Number((15 + (i * 3.75)).toFixed(2))),
        discount_rate: i % 12 === 0 ? null : Number(((i % 5) * 0.05).toFixed(2)),
        status: i % 4 === 0 ? 'ACTIVE' : (i % 4 === 1 ? 'active' : (i % 4 === 2 ? ' Active ' : 'INACTIVE')),
        country: i % 8 === 0 ? null : (i % 3 === 0 ? 'USA' : (i % 3 === 1 ? 'Canada' : 'UK')),
        score: i === 65 ? -10.0 : Number((50 + (i % 50)).toFixed(1)),
        rating: 1 + (i % 5),
        notes: i % 7 === 0 ? null : (i % 5 === 0 ? '' : `Account note ${i}`)
      });
    }

    // Add 10 duplicate rows to reach exactly 310 rows
    for (let d = 1; d <= 10; d++) {
      rows.push({ ...rows[d - 1] });
    }

    return await this.registerDataset(sessionId, {
      sourceName: name,
      fileType: 'CSV',
      columns,
      rows
    });
  }

  /**
   * Resolves any dataset identifier (id, display name, table name) to its physical SQLite table name
   */
  public getPhysicalTableName(sessionIdOrStoreKey: string, identifier: string): string {
    const ds = this.findDataset(sessionIdOrStoreKey, identifier);
    if (ds) return ds.tableName;
    return ImportSecurity.toSafeSqlTableName(identifier);
  }

  /**
   * Retrieves paginated / windowed preview data directly from SQLite
   * Enabling sub-millisecond retrieval of preview pages for 500,000+ row datasets.
   */
  public getDataPreview(
    sessionId: string,
    datasetId: string,
    options: number | PreviewOptions = 50
  ): DataPreview | null {
    const store = this.getStore(sessionId);
    const ds = store.datasets.get(datasetId);
    if (!ds) return null;

    let limit = 50;
    let offset = 0;
    let search = '';
    let sortColumn = '';
    let sortDirection: 'asc' | 'desc' = 'asc';

    if (typeof options === 'number') {
      limit = options;
    } else if (options && typeof options === 'object') {
      if (options.limit !== undefined) limit = Math.max(1, Math.min(options.limit, 1000));
      if (options.offset !== undefined) offset = Math.max(0, options.offset);
      if (options.search) search = options.search.trim();
      if (options.sortColumn) sortColumn = options.sortColumn.trim();
      if (options.sortDirection) sortDirection = options.sortDirection;
    }

    try {
      let query = `SELECT * FROM "${ds.tableName}"`;
      const queryParams: any[] = [];

      // Optional search filter
      if (search && ds.columns.length > 0) {
        const searchClauses = ds.columns.map(c => `CAST("${c.name.replace(/"/g, '""')}" AS TEXT) LIKE ?`);
        query += ` WHERE ${searchClauses.join(' OR ')}`;
        for (let i = 0; i < ds.columns.length; i++) {
          queryParams.push(`%${search}%`);
        }
      }

      // Optional sorting
      if (sortColumn && ds.columns.some(c => c.name === sortColumn)) {
        const safeDir = sortDirection.toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
        query += ` ORDER BY "${sortColumn.replace(/"/g, '""')}" ${safeDir}`;
      }

      query += ` LIMIT ? OFFSET ?;`;
      queryParams.push(limit, offset);

      const stmt = store.db.prepare(query);
      const rows = stmt.all(...queryParams) as Record<string, unknown>[];

      return {
        datasetId: ds.datasetId,
        datasetName: ds.name,
        fileType: ds.fileType,
        rowCount: ds.rowCount,
        totalRows: ds.rowCount,
        columnCount: ds.columns.length,
        columns: ds.columns,
        rows,
        previewRowCount: rows.length
      };
    } catch (err) {
      Logger.warn('Fast preview query failed, falling back to cached previewRows', { err });
      return {
        datasetId: ds.datasetId,
        datasetName: ds.name,
        fileType: ds.fileType,
        rowCount: ds.rowCount,
        totalRows: ds.rowCount,
        columnCount: ds.columns.length,
        columns: ds.columns,
        rows: ds.previewRows.slice(0, limit),
        previewRowCount: Math.min(ds.previewRows.length, limit)
      };
    }
  }

  public getPreview(sessionId: string, datasetId: string): DataPreview | null {
    return this.getDataPreview(sessionId, datasetId, 50);
  }

  /**
   * Renames an imported dataset
   */
  public renameDataset(sessionId: string, datasetId: string, newName: string): ImportedDataset {
    const store = this.getStore(sessionId);
    const ds = store.datasets.get(datasetId);
    if (!ds) {
      throw new Error(`Dataset with ID '${datasetId}' not found.`);
    }

    const cleanName = newName.trim();
    if (!cleanName) {
      throw new Error('Dataset name cannot be empty.');
    }

    ds.name = cleanName;
    if (ds.profile) {
      ds.profile.datasetName = cleanName;
    }

    return ds;
  }

  /**
   * Removes an imported dataset and drops its in-memory table
   */
  public removeDataset(sessionId: string, datasetId: string): boolean {
    const store = this.getStore(sessionId);
    const ds = store.datasets.get(datasetId);
    if (!ds) return false;

    try {
      store.db.exec(`DROP TABLE IF EXISTS "${ds.tableName}";`);
    } catch (e) {}

    store.tableToDatasetMap.delete(ds.tableName);
    store.datasets.delete(datasetId);

    Logger.info('Imported dataset removed', { sessionId, datasetId, tableName: ds.tableName });
    return true;
  }

  public deleteDataset(sessionId: string, datasetId: string): boolean {
    return this.removeDataset(sessionId, datasetId);
  }

  /**
   * Lists discovered tables conforming to DiscoveredTable interface
   */
  public listDiscoveredTables(sessionId: string): DiscoveredTable[] {
    const store = this.getStore(sessionId);
    return Array.from(store.datasets.values()).map(ds => ({
      schema: 'imported',
      name: ds.tableName,
      displayName: ds.name || ds.tableName,
      datasetId: ds.datasetId,
      type: 'TABLE',
      approximateRowCount: ds.rowCount
    }));
  }

  /**
   * Retrieves TableDetailsResult conforming to DatabaseAdapter interface
   */
  public getTableDetails(sessionId: string, tableName: string): TableDetailsResult | null {
    const ds = this.findDataset(sessionId, tableName);
    if (!ds) return null;

    const columns: TableColumnInfo[] = ds.columns.map((c, idx) => ({
      name: c.name,
      dataType: c.dataType,
      isNullable: c.isNullable,
      defaultValue: null,
      isPrimaryKey: idx === 0,
      isForeignKey: false
    }));

    return {
      schema: 'imported',
      name: ds.tableName,
      type: 'TABLE',
      columnCount: ds.columns.length,
      approximateRowCount: ds.rowCount,
      columns,
      outgoingRelationships: [],
      incomingRelationships: []
    };
  }

  /**
   * Executes a read-only analytical SQL query on imported datasets
   */
  public async executeQuery(
    sessionId: string,
    sql: string,
    options: { maxRows?: number; timeoutMs?: number } = {}
  ): Promise<QueryResultData> {
    const startTime = Date.now();
    let store = this.getStore(sessionId);

    // Validate read-only analytical safety
    const safety = QuerySafetyValidator.validate(sql);
    if (!safety.isValid) {
      throw new Error(`Query safety violation: ${safety.error}`);
    }

    const maxRows = options.maxRows || 1000;
    
    // Adapt any "imported." prefix if user used qualified schema: "imported"."table" -> "table"
    let normalizedSql = sql.replace(/\b(FROM|JOIN)\s+"?imported"?\."?([a-zA-Z0-9_]+)"?/gi, '$1 "$2"');

    // If the SQL references any dataset by display name or datasetId, resolve it to physical tableName
    const allDatasets = Array.from(store.datasets.values());
    for (const ds of allDatasets) {
      if (ds.name !== ds.tableName) {
        // Replace occurrences of ds.name in FROM / JOIN clauses
        const escapedName = ds.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`\\b(FROM|JOIN)\\s+["']?${escapedName}["']?`, 'gi');
        normalizedSql = normalizedSql.replace(regex, `$1 "${ds.tableName}"`);
      }
    }

    try {
      let stmt: any;
      try {
        stmt = store.db.prepare(normalizedSql);
      } catch (prepErr: any) {
        // Attempt execution feedback repair for compound query syntax errors (e.g. ORDER BY before UNION ALL)
        const repairRes = SqlRepairEngine.repairExecutionError(normalizedSql, prepErr.message || '', 'sqlite');
        if (repairRes.wasRepaired) {
          try {
            stmt = store.db.prepare(repairRes.repairedSql);
            normalizedSql = repairRes.repairedSql;
          } catch {}
        }

        // If table not found in this specific store, check if it exists in a related session store
        if (!stmt && prepErr.message?.includes('no such table')) {
          const match = normalizedSql.match(/\b(?:FROM|JOIN)\s+"?([a-zA-Z0-9_]+)"?/i);
          const targetTable = match ? match[1] : null;
          if (targetTable) {
            const foundDs = this.findDataset(sessionId, targetTable);
            if (foundDs) {
              // Find the store containing this dataset
              for (const [, candidateStore] of this.sessionStores.entries()) {
                if (candidateStore.datasets.has(foundDs.datasetId)) {
                  store = candidateStore;
                  stmt = store.db.prepare(normalizedSql);
                  break;
                }
              }
            }
          }
        }
        if (!stmt) throw prepErr;
      }

      const rawRows = stmt.all() as Record<string, unknown>[];
      const executionTimeMs = Date.now() - startTime;

      const isTruncated = rawRows.length > maxRows;
      const rows = isTruncated ? rawRows.slice(0, maxRows) : rawRows;

      // Extract columns from rows with type inference
      const columnNames = rows.length > 0 ? Object.keys(rows[0]) : [];
      const columns = columnNames.map(name => {
        let dataType = 'text';
        for (const r of rows) {
          const val = r[name];
          if (val !== null && val !== undefined) {
            if (typeof val === 'number') {
              dataType = Number.isInteger(val) ? 'integer' : 'numeric';
            } else if (typeof val === 'boolean') {
              dataType = 'boolean';
            }
            break;
          }
        }
        return {
          name,
          dataType
        };
      });

      return {
        columns,
        rows,
        rowCount: rows.length,
        executionTimeMs,
        isTruncated,
        totalAvailableRows: rawRows.length
      };
    } catch (err: any) {
      if (err.message && err.message.includes('no such table')) {
        const match = normalizedSql.match(/\b(?:FROM|JOIN)\s+"?([a-zA-Z0-9_]+)"?/i);
        const tableName = match ? match[1] : 'unknown';
        throw new Error(`Imported dataset table '${tableName}' is unavailable in the current workspace. Please ensure the dataset is imported.`);
      }
      throw new Error(`SQL execution error on imported dataset: ${err.message}`);
    }
  }

  /**
   * Exports a dataset to CSV, JSON, or XLSX format with formula injection protection and streaming chunks
   */
  public exportDataset(
    sessionId: string,
    datasetId: string,
    format: ExportFormat
  ): { mimeType: string; fileName: string; content: string | Buffer } {
    const startTime = Date.now();
    const store = this.getStore(sessionId);
    const ds = store.datasets.get(datasetId);
    if (!ds) {
      throw new Error(`Dataset with ID '${datasetId}' not found.`);
    }

    const safeBaseName = ds.name.replace(/[^a-zA-Z0-9_-]/g, '_');
    const jobManager = PerformanceJobManager.getInstance();

    if (format === 'json') {
      const stmt = store.db.prepare(`SELECT * FROM "${ds.tableName}";`);
      const allRows = stmt.all() as Record<string, unknown>[];
      const jsonContent = JSON.stringify(allRows, null, 2);

      jobManager.recordMetric({
        operation: 'EXPORT_JSON',
        datasetId,
        rowCount: ds.rowCount,
        durationMs: Date.now() - startTime,
        rowsPerSecond: Math.round((ds.rowCount / Math.max(Date.now() - startTime, 1)) * 1000),
        strategyUsed: 'JSON Stream Stringify'
      });

      return {
        mimeType: 'application/json; charset=utf-8',
        fileName: `${safeBaseName}.json`,
        content: jsonContent
      };
    }

    if (format === 'csv') {
      const colNames = ds.columns.map(c => c.name);
      const headerLine = colNames.map(c => `"${c.replace(/"/g, '""')}"`).join(',');

      // Chunked extraction from SQLite to avoid giant single memory arrays
      const chunkSize = 25000;
      const csvLines: string[] = [headerLine];
      let offset = 0;

      while (offset < ds.rowCount) {
        const stmt = store.db.prepare(`SELECT * FROM "${ds.tableName}" LIMIT ? OFFSET ?;`);
        const chunkRows = stmt.all(chunkSize, offset) as Record<string, unknown>[];
        if (chunkRows.length === 0) break;

        for (let i = 0; i < chunkRows.length; i++) {
          const row = chunkRows[i];
          const lineCells = colNames.map(c => {
            const val = row[c];
            if (val === null || val === undefined) return '';
            const safeVal = ImportSecurity.sanitizeFormulaInjection(val);
            return `"${String(safeVal).replace(/"/g, '""')}"`;
          });
          csvLines.push(lineCells.join(','));
        }
        offset += chunkRows.length;
      }

      // Include UTF-8 BOM so Excel opens UTF-8 properly
      const csvContent = '\uFEFF' + csvLines.join('\r\n');

      jobManager.recordMetric({
        operation: 'EXPORT_CSV',
        datasetId,
        rowCount: ds.rowCount,
        durationMs: Date.now() - startTime,
        rowsPerSecond: Math.round((ds.rowCount / Math.max(Date.now() - startTime, 1)) * 1000),
        strategyUsed: 'Chunked Cursor CSV with Formula Sanitization'
      });

      return {
        mimeType: 'text/csv; charset=utf-8',
        fileName: `${safeBaseName}.csv`,
        content: csvContent
      };
    }

    if (format === 'xlsx') {
      const stmt = store.db.prepare(`SELECT * FROM "${ds.tableName}";`);
      const allRows = stmt.all() as Record<string, unknown>[];

      const sanitizedRows = allRows.map(row => {
        const cleanRow: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row)) {
          cleanRow[k] = ImportSecurity.sanitizeFormulaInjection(v);
        }
        return cleanRow;
      });

      const worksheet = XLSX.utils.json_to_sheet(sanitizedRows);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, ds.name.slice(0, 31));

      const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });

      jobManager.recordMetric({
        operation: 'EXPORT_XLSX',
        datasetId,
        rowCount: ds.rowCount,
        durationMs: Date.now() - startTime,
        rowsPerSecond: Math.round((ds.rowCount / Math.max(Date.now() - startTime, 1)) * 1000),
        strategyUsed: 'XLSX Workbook Export with Formula Sanitization'
      });

      return {
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        fileName: `${safeBaseName}.xlsx`,
        content: buffer
      };
    }

    throw new Error(`Unsupported export format: ${format}`);
  }

  /**
   * Returns analytical capability matrix for imported datasets
   */
  public getCapabilities(): OperationSupportStatus[] {
    return [
      { operation: 'Filtering', category: 'BASIC', status: 'SUPPORTED' },
      { operation: 'Aggregation', category: 'AGGREGATION', status: 'SUPPORTED' },
      { operation: 'Grouping & HAVING', category: 'GROUPING', status: 'SUPPORTED' },
      { operation: 'Calculations & CASE', category: 'CALCULATIONS', status: 'SUPPORTED' },
      { operation: 'Date Analysis', category: 'DATE_ANALYSIS', status: 'SUPPORTED' },
      { operation: 'Ranking', category: 'RANKING', status: 'SUPPORTED' },
      { operation: 'Window Functions', category: 'WINDOW_FUNCTIONS', status: 'SUPPORTED' },
      { operation: 'Custom Columns', category: 'CUSTOM_COLUMNS', status: 'SUPPORTED' },
      { operation: 'Data Quality Profiling', category: 'DATA_QUALITY', status: 'SUPPORTED' },
      { operation: 'Cohort Analysis', category: 'ADVANCED_ANALYTICS', status: 'SUPPORTED' },
      { operation: 'Retention Analysis', category: 'ADVANCED_ANALYTICS', status: 'SUPPORTED' },
      { operation: 'Conversion Funnel', category: 'ADVANCED_ANALYTICS', status: 'SUPPORTED' },
      { operation: 'Multi-Dataset Joins', category: 'JOIN', status: 'SUPPORTED', reason: 'Cross-table JOIN on matching column names' },
      { operation: 'Foreign Key Auto-Discovery', category: 'SCHEMA', status: 'NOT APPLICABLE', reason: 'File datasets do not maintain foreign key constraints' },
      { operation: 'Stored Procedures', category: 'SYSTEM', status: 'UNSUPPORTED', reason: 'Stored procedures are not available on imported files' }
    ];
  }

  public getOperationCapabilities(sessionId?: string, datasetId?: string): OperationSupportStatus[] {
    return this.getCapabilities();
  }
}
