import { TableSchemaContext } from './SchemaContextService';
import { SqlParser, ParsedSqlQuery, COMMON_SQL_KEYWORDS } from './SqlParser';

export interface SchemaValidationResult {
  isValid: boolean;
  invalidTables: string[];
  invalidColumns: { table?: string; column: string; reason: string }[];
  details?: string;
  relationDetails?: {
    physicalTables: string[];
    views: string[];
    ctes: string[];
    subqueries: string[];
    columnAliases: string[];
  };
}

export class SchemaValidator {
  /**
   * Validates generated SQL against verified schema tables, views, CTEs, and column definitions
   */
  public static validate(
    sql: string,
    knownTables: TableSchemaContext[]
  ): SchemaValidationResult {
    const invalidTables: string[] = [];
    const invalidColumns: { table?: string; column: string; reason: string }[] = [];

    // 1. Fast lookup for known physical tables and views
    const tableMap = new Map<string, TableSchemaContext>();
    const viewSet = new Set<string>();

    for (const t of knownTables) {
      const lowerTable = t.tableName.toLowerCase();
      const lowerFull = `${(t.schemaName || 'public').toLowerCase()}.${lowerTable}`;

      tableMap.set(lowerTable, t);
      tableMap.set(lowerFull, t);

      const isView = t.tableType === 'VIEW' || (t as any).table_type === 'VIEW' || (t as any).type === 'VIEW';
      if (isView) {
        viewSet.add(lowerTable);
        viewSet.add(lowerFull);
      }
    }

    // 2. Parse query structure with SqlParser (extracts WITH ctes, subqueries, aliases, relations)
    const parsed: ParsedSqlQuery = SqlParser.parse(sql, knownTables);

    // Collect CTE names declared in the WITH clause
    const cteNames = new Set(parsed.ctes.map(c => c.name.toLowerCase()));
    const subqueryAliases = new Set(parsed.subqueryAliases.map(s => s.toLowerCase()));
    const columnAliases = new Set(parsed.columnAliases.map(a => a.toLowerCase()));

    // Categorized relations
    const detectedPhysicalTables: string[] = [];
    const detectedViews: string[] = [];
    const detectedCtes: string[] = [];
    const detectedSubqueries: string[] = Array.from(subqueryAliases);

    // Map for qualifier resolution (alias or relation name -> TableSchemaContext)
    const physicalAliasMap = new Map<string, TableSchemaContext>();
    const cteAliasMap = new Set<string>();

    // 3. Inspect every relation referenced in FROM / JOIN clauses
    for (const rel of parsed.relations) {
      const clean = rel.cleanName;
      const alias = rel.alias ? rel.alias.toLowerCase() : undefined;

      // Check A: Is it a CTE?
      if (cteNames.has(clean)) {
        if (!detectedCtes.includes(clean)) detectedCtes.push(clean);
        cteAliasMap.add(clean);
        if (alias) cteAliasMap.add(alias);
        continue; // Valid! CTEs are NOT physical tables.
      }

      // Check B: Is it a subquery alias?
      if (subqueryAliases.has(clean)) {
        if (!detectedSubqueries.includes(clean)) detectedSubqueries.push(clean);
        if (alias) cteAliasMap.add(alias);
        continue; // Valid!
      }

      // Check C: Is it a physical table or view in knownTables?
      const matched = tableMap.get(clean);
      if (matched) {
        const isView = viewSet.has(clean) || matched.tableType === 'VIEW' || (matched as any).table_type === 'VIEW' || (matched as any).type === 'VIEW';
        if (isView) {
          if (!detectedViews.includes(clean)) detectedViews.push(clean);
        } else {
          if (!detectedPhysicalTables.includes(clean)) detectedPhysicalTables.push(clean);
        }

        physicalAliasMap.set(matched.tableName.toLowerCase(), matched);
        if (matched.schemaName) {
          physicalAliasMap.set(`${matched.schemaName.toLowerCase()}.${matched.tableName.toLowerCase()}`, matched);
        }
        if (alias && !COMMON_SQL_KEYWORDS.has(alias)) {
          physicalAliasMap.set(alias, matched);
        }
        continue; // Valid!
      }

      // If it is NOT a CTE, NOT a subquery alias, and NOT a known physical table/view:
      if (!invalidTables.includes(rel.rawName)) {
        invalidTables.push(rel.rawName);
      }
    }

    if (invalidTables.length > 0) {
      const availableList = knownTables.map(t => `"${t.schemaName || 'public'}"."${t.tableName}"`).join(', ');
      return {
        isValid: false,
        invalidTables,
        invalidColumns: [],
        details: `Invalid table(s) referenced: ${invalidTables.join(', ')}. Available tables in database: ${availableList || '(none)'}.`,
        relationDetails: {
          physicalTables: detectedPhysicalTables,
          views: detectedViews,
          ctes: detectedCtes,
          subqueries: detectedSubqueries,
          columnAliases: Array.from(columnAliases)
        }
      };
    }

    // 4. Validate qualified column references: alias.column or table.column
    // Only check columns where qualifier is a verified PHYSICAL table or view
    const qualifiedColRegex = /\b([a-zA-Z0-9_"]+)\.([a-zA-Z0-9_"]+)\b/g;
    let match: RegExpExecArray | null;

    while ((match = qualifiedColRegex.exec(parsed.sanitizedSql)) !== null) {
      const qualifier = match[1].replace(/"/g, '').toLowerCase();
      const colName = match[2].replace(/"/g, '').toLowerCase();

      // If qualifier is a schema name matching table, skip
      if (tableMap.has(`${qualifier}.${colName}`)) {
        continue;
      }

      // If qualifier points to a CTE or subquery:
      // Do NOT check against physical table columns!
      if (cteAliasMap.has(qualifier) || cteNames.has(qualifier) || subqueryAliases.has(qualifier)) {
        continue;
      }

      // If qualifier is a physical table or physical table alias
      const targetTable = physicalAliasMap.get(qualifier);
      if (targetTable) {
        const colExists = targetTable.columns.some(c => c.name.toLowerCase() === colName);
        if (!colExists) {
          // Avoid duplicate report
          if (!invalidColumns.some(c => c.column.toLowerCase() === colName && c.table === `"${targetTable.schemaName}"."${targetTable.tableName}"`)) {
            invalidColumns.push({
              table: `"${targetTable.schemaName}"."${targetTable.tableName}"`,
              column: colName,
              reason: `Column '${colName}' does not exist in table '${targetTable.tableName}'. Available columns: [${targetTable.columns.map(c => c.name).join(', ')}]`
            });
          }
        }
      }
    }

    // 5. If single PHYSICAL table query (and no CTEs), verify simple unqualified columns
    if (detectedPhysicalTables.length === 1 && detectedCtes.length === 0 && detectedViews.length === 0) {
      const singleTable = tableMap.get(detectedPhysicalTables[0].toLowerCase());
      if (singleTable) {
        const validColNames = new Set(singleTable.columns.map(c => c.name.toLowerCase()));

        // Extract words that might be column identifiers
        const words = parsed.sanitizedSql
          .replace(/\b\d+(?:\.\d+)?\b/g, '') // remove numbers
          .match(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g) || [];

        for (const word of words) {
          const lower = word.toLowerCase();
          if (
            COMMON_SQL_KEYWORDS.has(lower) ||
            lower === singleTable.tableName.toLowerCase() ||
            lower === singleTable.schemaName.toLowerCase() ||
            columnAliases.has(lower) ||
            physicalAliasMap.has(lower)
          ) {
            continue;
          }

          // Check if word is defined as an alias like "AS total_sales"
          if (columnAliases.has(lower)) {
            continue;
          }

          // Flag only if word appears in WHERE or GROUP BY and doesn't exist
          if (
            !validColNames.has(lower) &&
            (new RegExp(`\\bwhere\\b[\\s\\S]*?\\b${word}\\b`, 'i').test(parsed.sanitizedSql) ||
             new RegExp(`\\bgroup\\s+by\\b[\\s\\S]*?\\b${word}\\b`, 'i').test(parsed.sanitizedSql))
          ) {
            if (!invalidColumns.some(c => c.column.toLowerCase() === lower)) {
              invalidColumns.push({
                table: `"${singleTable.schemaName}"."${singleTable.tableName}"`,
                column: word,
                reason: `Column '${word}' does not exist in table '${singleTable.tableName}'. Available columns: [${singleTable.columns.map(c => c.name).join(', ')}]`
              });
            }
          }
        }
      }
    }

    if (invalidColumns.length > 0) {
      return {
        isValid: false,
        invalidTables: [],
        invalidColumns,
        details: invalidColumns.map(c => c.reason).join('; '),
        relationDetails: {
          physicalTables: detectedPhysicalTables,
          views: detectedViews,
          ctes: detectedCtes,
          subqueries: detectedSubqueries,
          columnAliases: Array.from(columnAliases)
        }
      };
    }

    return {
      isValid: true,
      invalidTables: [],
      invalidColumns: [],
      relationDetails: {
        physicalTables: detectedPhysicalTables,
        views: detectedViews,
        ctes: detectedCtes,
        subqueries: detectedSubqueries,
        columnAliases: Array.from(columnAliases)
      }
    };
  }
}
