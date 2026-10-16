import {
  DatabaseAdapter,
  DiscoveredTable,
  TableDetailsResult,
  DatabaseRelationship,
  TableColumnInfo
} from '../database/DatabaseAdapter';
import { ImportedDataset } from '../../src/types/import';

export interface TableSchemaContext {
  schemaName: string;
  tableName: string;
  fullTableName: string;
  tableType: string;
  columns: {
    name: string;
    dataType: string;
    isNullable: boolean;
    isPrimaryKey: boolean;
    isForeignKey: boolean;
    columnDefault: string | null;
  }[];
  primaryKeys: string[];
  foreignKeys: {
    column: string;
    targetSchema: string;
    targetTable: string;
    targetColumn: string;
  }[];
}

export interface SchemaContextResult {
  tables: TableSchemaContext[];
  relationships: DatabaseRelationship[];
  selectedTableContext?: string;
  databaseType: string;
  totalTablesCount: number;
  omittedTablesCount: number;
  omittedColumnsCount?: number;
  formattedPromptContext: string;
  availableTableNames: string[];
  isCached?: boolean;
}

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

interface AdapterMetadataCache {
  tables?: CacheEntry<DiscoveredTable[]>;
  relationships?: CacheEntry<DatabaseRelationship[]>;
  tableDetails: Map<string, CacheEntry<TableDetailsResult>>;
}

export class SchemaContextService {
  private static readonly CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes cache TTL
  private static adapterCaches = new WeakMap<object, AdapterMetadataCache>();

  /**
   * Clears metadata caches
   */
  public static clearCache(): void {
    this.adapterCaches = new WeakMap<object, AdapterMetadataCache>();
  }

  private static getAdapterCache(adapter: DatabaseAdapter): AdapterMetadataCache {
    let cache = this.adapterCaches.get(adapter);
    if (!cache) {
      cache = {
        tableDetails: new Map<string, CacheEntry<TableDetailsResult>>()
      };
      this.adapterCaches.set(adapter, cache);
    }
    return cache;
  }

  /**
   * Retrieves tables with caching to eliminate redundant catalog queries
   */
  public static async getCachedTables(adapter: DatabaseAdapter): Promise<DiscoveredTable[]> {
    const cache = this.getAdapterCache(adapter);
    const now = Date.now();
    if (cache.tables && now - cache.tables.timestamp < this.CACHE_TTL_MS) {
      return cache.tables.data;
    }
    const fresh = await adapter.getTables();
    cache.tables = { data: fresh, timestamp: now };
    return fresh;
  }

  /**
   * Retrieves relationships with caching
   */
  public static async getCachedRelationships(adapter: DatabaseAdapter): Promise<DatabaseRelationship[]> {
    const cache = this.getAdapterCache(adapter);
    const now = Date.now();
    if (cache.relationships && now - cache.relationships.timestamp < this.CACHE_TTL_MS) {
      return cache.relationships.data;
    }
    const fresh = await adapter.getRelationships();
    cache.relationships = { data: fresh, timestamp: now };
    return fresh;
  }

  /**
   * Retrieves table details with caching
   */
  public static async getCachedTableDetails(
    adapter: DatabaseAdapter,
    schema: string,
    name: string
  ): Promise<TableDetailsResult> {
    const cache = this.getAdapterCache(adapter);
    const key = `${schema}.${name}`;
    const cached = cache.tableDetails.get(key);
    const now = Date.now();
    if (cached && now - cached.timestamp < this.CACHE_TTL_MS) {
      return cached.data;
    }
    const fresh = await adapter.getTableDetails(schema, name);
    if (fresh) {
      cache.tableDetails.set(key, { data: fresh, timestamp: now });
    }
    return fresh;
  }

  /**
   * Retrieves and filters verified schema context for the AI prompt
   */
  public static async buildContext(
    adapter: DatabaseAdapter,
    question: string,
    selectedTable?: { schema: string; name: string }
  ): Promise<SchemaContextResult> {
    // 1. Fetch tables and relationships concurrently using cache
    const [allTables, relationships] = await Promise.all([
      this.getCachedTables(adapter),
      this.getCachedRelationships(adapter)
    ]);

    const availableTableNames = allTables.map(t => `${t.schema}.${t.name}`);

    // If no tables discovered
    if (allTables.length === 0) {
      return {
        tables: [],
        relationships: [],
        databaseType: adapter.type,
        totalTablesCount: 0,
        omittedTablesCount: 0,
        formattedPromptContext: 'NO_TABLES_FOUND: The connected database currently has no accessible user tables.',
        availableTableNames: []
      };
    }

    // 2. Select ONLY relevant tables based on question tokens and relationships
    const relevantTables = this.rankRelevantTables(allTables, relationships, question, selectedTable);

    // 3. Parallelize independent metadata requests for all relevant tables
    const detailsResults = await Promise.all(
      relevantTables.map(tbl => this.getCachedTableDetails(adapter, tbl.schema, tbl.name))
    );

    let omittedColumnsCount = 0;
    const tableContexts: TableSchemaContext[] = [];

    for (let i = 0; i < relevantTables.length; i++) {
      const tbl = relevantTables[i];
      const details = detailsResults[i];
      if (!details) continue;

      const fks = (details.outgoingRelationships || []).map(r => ({
        column: r.sourceColumn,
        targetSchema: r.targetSchema,
        targetTable: r.targetTable,
        targetColumn: r.targetColumn
      }));

      const pks = details.columns
        .filter((c: TableColumnInfo) => c.isPrimaryKey)
        .map((c: TableColumnInfo) => c.name);

      // Relevant column selection: if table has > 12 columns, prune non-essential columns
      const prunedColumns = this.selectRelevantColumns(details.columns, question);
      if (details.columns.length > prunedColumns.length) {
        omittedColumnsCount += details.columns.length - prunedColumns.length;
      }

      tableContexts.push({
        schemaName: tbl.schema,
        tableName: tbl.name,
        fullTableName: `${tbl.schema}.${tbl.name}`,
        tableType: tbl.type,
        columns: prunedColumns.map((c: TableColumnInfo) => ({
          name: c.name,
          dataType: c.dataType,
          isNullable: c.isNullable,
          isPrimaryKey: c.isPrimaryKey,
          isForeignKey: c.isForeignKey,
          columnDefault: c.defaultValue || null
        })),
        primaryKeys: pks,
        foreignKeys: fks
      });
    }

    // 4. Format verified schema context into strict, concise prompt text
    const formattedPromptContext = this.formatContextString(
      tableContexts,
      relationships,
      selectedTable,
      allTables.length,
      allTables.length - relevantTables.length,
      adapter.type,
      omittedColumnsCount
    );

    return {
      tables: tableContexts,
      relationships,
      selectedTableContext: selectedTable ? `${selectedTable.schema}.${selectedTable.name}` : undefined,
      databaseType: adapter.type,
      totalTablesCount: allTables.length,
      omittedTablesCount: allTables.length - relevantTables.length,
      omittedColumnsCount,
      formattedPromptContext,
      availableTableNames
    };
  }

  public static buildContextForDatasets(
    datasets: ImportedDataset[],
    question: string,
    selectedTable?: { schema: string; name: string }
  ): SchemaContextResult {
    if (!datasets || datasets.length === 0) {
      return {
        tables: [],
        relationships: [],
        databaseType: 'SQLite',
        totalTablesCount: 0,
        omittedTablesCount: 0,
        formattedPromptContext: 'NO_TABLES_FOUND: No imported datasets or tables are currently loaded.',
        availableTableNames: []
      };
    }

    const availableTableNames = datasets.map(d => d.tableName);

    // If multiple datasets, select the most relevant ones to avoid prompt bloat
    let targetDatasets = datasets;
    if (datasets.length > 3) {
      const qLower = question.toLowerCase();
      const scored = datasets.map(ds => {
        let score = 0;
        const nameLower = ds.tableName.toLowerCase();
        if (selectedTable && selectedTable.name.toLowerCase() === nameLower) score += 50;
        if (qLower.includes(nameLower)) score += 30;
        for (const col of ds.columns) {
          if (qLower.includes(col.name.toLowerCase())) score += 10;
        }
        return { dataset: ds, score };
      });
      scored.sort((a, b) => b.score - a.score);
      targetDatasets = scored.slice(0, 3).map(s => s.dataset);
      if (targetDatasets.length === 0) targetDatasets = [datasets[0]];
    }

    let omittedCols = 0;
    const tableContexts: TableSchemaContext[] = targetDatasets.map(ds => {
      const prunedCols = this.selectRelevantDatasetColumns(ds.columns, question);
      if (ds.columns.length > prunedCols.length) {
        omittedCols += ds.columns.length - prunedCols.length;
      }
      return {
        schemaName: ds.schema || 'imported',
        tableName: ds.tableName,
        fullTableName: ds.tableName,
        tableType: 'TABLE',
        columns: prunedCols.map(c => ({
          name: c.name,
          dataType: c.dataType || 'text',
          isNullable: c.isNullable !== false,
          isPrimaryKey: false,
          isForeignKey: false,
          columnDefault: null
        })),
        primaryKeys: [],
        foreignKeys: []
      };
    });

    const formattedPromptContext = this.formatContextString(
      tableContexts,
      [],
      selectedTable,
      datasets.length,
      datasets.length - targetDatasets.length,
      'SQLite',
      omittedCols
    );

    return {
      tables: tableContexts,
      relationships: [],
      selectedTableContext: selectedTable ? selectedTable.name : (targetDatasets[0] ? targetDatasets[0].tableName : undefined),
      databaseType: 'SQLite',
      totalTablesCount: datasets.length,
      omittedTablesCount: datasets.length - targetDatasets.length,
      omittedColumnsCount: omittedCols,
      formattedPromptContext,
      availableTableNames
    };
  }

  /**
   * Selects relevant columns: preserves PKs, FKs, and columns matching tokens or analytical attributes
   */
  private static selectRelevantColumns(columns: TableColumnInfo[], question: string): TableColumnInfo[] {
    // If table has <= 12 columns, keep all
    if (columns.length <= 12) {
      return columns;
    }

    const qTokens = question.toLowerCase().replace(/[^a-z0-9_\s]/g, ' ').split(/\s+/).filter(t => t.length > 2);
    const analyticalKeywords = [
      'id', 'key', 'sales', 'sale', 'amount', 'total', 'profit', 'margin', 'cost', 'price',
      'revenue', 'qty', 'quantity', 'date', 'created_at', 'status', 'name', 'title', 'category',
      'type', 'code', 'customer', 'user', 'product', 'item'
    ];

    const selected: TableColumnInfo[] = [];
    const remaining: TableColumnInfo[] = [];

    for (const col of columns) {
      const colLower = col.name.toLowerCase();
      // Always preserve Primary Keys and Foreign Keys
      if (col.isPrimaryKey || col.isForeignKey) {
        selected.push(col);
        continue;
      }

      // Check if column name directly matches question token
      const matchesToken = qTokens.some(t => colLower.includes(t) || t.includes(colLower));
      const matchesKeyword = analyticalKeywords.some(k => colLower.includes(k));

      if (matchesToken || matchesKeyword) {
        selected.push(col);
      } else {
        remaining.push(col);
      }
    }

    // Ensure we provide enough context (up to 16 columns)
    while (selected.length < 12 && remaining.length > 0) {
      selected.push(remaining.shift()!);
    }

    return selected;
  }

  private static selectRelevantDatasetColumns(columns: any[], question: string): any[] {
    if (columns.length <= 12) {
      return columns;
    }
    const qTokens = question.toLowerCase().replace(/[^a-z0-9_\s]/g, ' ').split(/\s+/).filter(t => t.length > 2);
    const analyticalKeywords = [
      'id', 'key', 'sales', 'sale', 'amount', 'total', 'profit', 'margin', 'cost', 'price',
      'revenue', 'qty', 'quantity', 'date', 'status', 'name', 'category', 'type'
    ];

    const selected: any[] = [];
    const remaining: any[] = [];

    for (const col of columns) {
      const colLower = (col.name || '').toLowerCase();
      const matchesToken = qTokens.some(t => colLower.includes(t) || t.includes(colLower));
      const matchesKeyword = analyticalKeywords.some(k => colLower.includes(k));
      if (matchesToken || matchesKeyword) {
        selected.push(col);
      } else {
        remaining.push(col);
      }
    }

    while (selected.length < 12 && remaining.length > 0) {
      selected.push(remaining.shift()!);
    }

    return selected;
  }

  /**
   * Filters and ranks tables based on semantic relevance to the question.
   * If total tables <= 2, includes both.
   * If > 2, scores relevance and preserves required join/foreign-key paths.
   */
  private static rankRelevantTables(
    allTables: DiscoveredTable[],
    relationships: DatabaseRelationship[],
    question: string,
    selectedTable?: { schema: string; name: string }
  ): DiscoveredTable[] {
    // If 1 or 2 tables, return all
    if (allTables.length <= 2) {
      return allTables;
    }

    const normalizedQuestion = question.toLowerCase();
    const tokens = normalizedQuestion
      .replace(/[^a-z0-9_\s]/g, ' ')
      .split(/\s+/)
      .filter(t => t.length > 2);

    // Expand analytical synonyms
    const synonyms: Record<string, string[]> = {
      product: ['item', 'product', 'good', 'article'],
      products: ['items', 'products', 'goods', 'articles'],
      sale: ['order', 'sale', 'revenue', 'transaction', 'invoice'],
      sales: ['orders', 'sales', 'revenue', 'transactions', 'invoices'],
      customer: ['user', 'customer', 'client', 'account'],
      customers: ['users', 'customers', 'clients', 'accounts'],
      profit: ['margin', 'profit', 'earning', 'gain', 'net']
    };

    const expandedTokens = new Set<string>(tokens);
    for (const t of tokens) {
      if (synonyms[t]) {
        for (const syn of synonyms[t]) expandedTokens.add(syn);
      }
    }

    const scoredTables = allTables.map(t => {
      let score = 0;
      const lowerName = t.name.toLowerCase();
      const lowerSchema = t.schema.toLowerCase();

      // Priority if active selected table
      if (
        selectedTable &&
        selectedTable.name.toLowerCase() === lowerName &&
        selectedTable.schema.toLowerCase() === lowerSchema
      ) {
        score += 60;
      }

      // Direct table name matching
      if (normalizedQuestion.includes(lowerName)) {
        score += 40;
      }

      // Token matching
      for (const token of expandedTokens) {
        if (lowerName === token) score += 25;
        else if (lowerName.includes(token) || token.includes(lowerName)) score += 15;
      }

      // Prefer standard 'public' schema
      if (lowerSchema === 'public') {
        score += 2;
      }

      return { table: t, score };
    });

    // Sort by score descending
    scoredTables.sort((a, b) => b.score - a.score);

    // Take top matching tables (up to 4)
    const topScored = scoredTables.filter(s => s.score > 0).slice(0, 4).map(item => item.table);
    if (topScored.length === 0) {
      // Fallback: take first 2 tables if no score
      topScored.push(...allTables.slice(0, Math.min(2, allTables.length)));
    }

    const selectedSet = new Set(topScored.map(t => `${t.schema}.${t.name}`));

    // Requirement 4: Preserve required foreign-key/join relationships between selected tables
    // Check for junction tables connecting selected tables:
    for (const relA of relationships) {
      for (const relB of relationships) {
        const bridgeCandidate = `${relA.sourceSchema}.${relA.sourceTable}`;
        if (bridgeCandidate === `${relB.sourceSchema}.${relB.sourceTable}`) {
          const targetA = `${relA.targetSchema}.${relA.targetTable}`;
          const targetB = `${relB.targetSchema}.${relB.targetTable}`;
          if (selectedSet.has(targetA) && selectedSet.has(targetB) && !selectedSet.has(bridgeCandidate)) {
            const bridgeObj = allTables.find(t => t.schema === relA.sourceSchema && t.name === relA.sourceTable);
            if (bridgeObj && selectedSet.size < 6) {
              topScored.push(bridgeObj);
              selectedSet.add(bridgeCandidate);
            }
          }
        }
      }
    }

    // Add direct foreign key partners for the selected tables up to max 6 tables
    for (const rel of relationships) {
      const source = `${rel.sourceSchema}.${rel.sourceTable}`;
      const target = `${rel.targetSchema}.${rel.targetTable}`;

      if (selectedSet.has(source) && !selectedSet.has(target) && selectedSet.size < 6) {
        const targetTableObj = allTables.find(t => t.schema === rel.targetSchema && t.name === rel.targetTable);
        if (targetTableObj) {
          topScored.push(targetTableObj);
          selectedSet.add(target);
        }
      } else if (selectedSet.has(target) && !selectedSet.has(source) && selectedSet.size < 6) {
        const sourceTableObj = allTables.find(t => t.schema === rel.sourceSchema && t.name === rel.sourceTable);
        if (sourceTableObj) {
          topScored.push(sourceTableObj);
          selectedSet.add(source);
        }
      }
    }

    return topScored;
  }

  /**
   * Formats the schema context into a clean, unambiguous representation
   */
  private static formatContextString(
    tables: TableSchemaContext[],
    relationships: DatabaseRelationship[],
    selectedTable?: { schema: string; name: string },
    totalTablesCount: number = tables.length,
    omittedTablesCount: number = 0,
    databaseType: string = 'unknown',
    omittedColumnsCount: number = 0
  ): string {
    const lines: string[] = [];

    lines.push('### VERIFIED DATABASE SCHEMA CONTEXT:');
    lines.push(`DIALECT: ${databaseType}`);
    if (selectedTable) {
      lines.push(`ACTIVE_SELECTED_TABLE: "${selectedTable.schema}"."${selectedTable.name}"`);
    }
    lines.push(`TOTAL_TABLES_IN_DATABASE: ${totalTablesCount}`);
    if (omittedTablesCount > 0) {
      lines.push(`NOTE: ${omittedTablesCount} non-relevant tables omitted for brevity.`);
    }
    if (omittedColumnsCount > 0) {
      lines.push(`NOTE: ${omittedColumnsCount} non-analytical columns omitted for brevity.`);
    }
    lines.push('');

    // Tables & Columns
    lines.push('### TABLES & COLUMNS:');
    for (const table of tables) {
      lines.push(`Table: "${table.schemaName}"."${table.tableName}" (${table.tableType})`);
      for (const col of table.columns) {
        let colMeta = `  - ${col.name} (${col.dataType})`;
        if (col.isPrimaryKey) colMeta += ' [PRIMARY KEY]';
        if (col.isForeignKey) colMeta += ' [FOREIGN KEY]';
        if (!col.isNullable) colMeta += ' [NOT NULL]';
        lines.push(colMeta);
      }
      lines.push('');
    }

    // Relationships
    lines.push('### CONFIRMED RELATIONSHIPS (JOIN PATHS):');
    const tableSet = new Set(tables.map(t => `${t.schemaName}.${t.tableName}`));
    const relevantRelationships = relationships.filter(
      r => tableSet.has(`${r.sourceSchema}.${r.sourceTable}`) || tableSet.has(`${r.targetSchema}.${r.targetTable}`)
    );

    if (relevantRelationships.length > 0) {
      for (const rel of relevantRelationships) {
        lines.push(
          `  "${rel.sourceSchema}"."${rel.sourceTable}"."${rel.sourceColumn}" -> "${rel.targetSchema}"."${rel.targetTable}"."${rel.targetColumn}"`
        );
      }
    } else {
      lines.push('  (No explicit foreign keys detected among these tables)');
    }

    return lines.join('\n');
  }
}
