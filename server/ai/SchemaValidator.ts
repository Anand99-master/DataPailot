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

export interface RelationSchema {
  name: string;
  cleanName: string;
  relationType: 'physical_table' | 'view' | 'cte' | 'subquery';
  columns: Set<string>;
  hasWildcard: boolean;
  schemaName?: string;
}

const SQL_FUNCTIONS = new Set([
  'count', 'sum', 'avg', 'min', 'max',
  'coalesce', 'nullif', 'greatest', 'least',
  'round', 'floor', 'ceil', 'abs', 'sign', 'sqrt', 'power',
  'lower', 'upper', 'trim', 'ltrim', 'rtrim', 'substr', 'substring', 'concat', 'length', 'replace', 'initcap',
  'strftime', 'date', 'time', 'datetime', 'julianday',
  'date_trunc', 'date_part', 'extract', 'now', 'current_date', 'current_time', 'current_timestamp', 'age',
  'to_char', 'to_date', 'to_number',
  'row_number', 'rank', 'dense_rank', 'ntile', 'lead', 'lag', 'first_value', 'last_value'
]);

function cleanId(id: string): string {
  return SqlParser.cleanIdentifier(id);
}

function rawId(id: string): string {
  return SqlParser.rawIdentifier(id);
}

export class SchemaValidator {
  /**
   * Helper to check if token is preceded by dot (c.id, "customers"."id")
   */
  private static isPrecededByDot(sql: string, idx: number): boolean {
    let p = idx - 1;
    while (p >= 0 && (sql[p] === '"' || sql[p] === '`' || sql[p] === ']' || /\s/.test(sql[p]))) {
      p--;
    }
    return p >= 0 && sql[p] === '.';
  }

  /**
   * Helper to check if token is followed by dot (c.id, public.customers)
   */
  private static isFollowedByDot(sql: string, endIdx: number): boolean {
    let p = endIdx;
    while (p < sql.length && (sql[p] === '"' || sql[p] === '`' || sql[p] === '[' || /\s/.test(sql[p]))) {
      p++;
    }
    return p < sql.length && sql[p] === '.';
  }

  /**
   * Helper to check if token is followed by opening parenthesis (function call)
   */
  private static isFollowedByParen(sql: string, endIdx: number): boolean {
    let p = endIdx;
    while (p < sql.length && (sql[p] === '"' || sql[p] === '`' || sql[p] === ']' || /\s/.test(sql[p]))) {
      p++;
    }
    return p < sql.length && sql[p] === '(';
  }

  /**
   * Validates qualified column references: alias.column, table.column, or schema.table.column
   */
  private static validateQualifiedColumns(
    sql: string,
    aliasToRelation: Map<string, RelationSchema>,
    tableMap: Map<string, TableSchemaContext>,
    allRelations: Map<string, RelationSchema>,
    invalidColumns: { table?: string; column: string; reason: string }[]
  ): void {
    const qualifiedRegex = /(?:([a-zA-Z0-9_"`\[\]]+)\.)?([a-zA-Z0-9_"`\[\]]+)\.([a-zA-Z0-9_"`\[\]*]+)/g;
    let match: RegExpExecArray | null;

    while ((match = qualifiedRegex.exec(sql)) !== null) {
      const p1 = match[1];
      const p2 = match[2];
      const p3 = match[3];

      if (p1) {
        // 3-part: schema.table.column (e.g. public.customers.non_existent or "public"."customers"."id")
        const schemaClean = cleanId(p1);
        const tableClean = cleanId(p2);
        const colClean = cleanId(p3);
        const colRaw = rawId(p3);

        const targetTable = tableMap.get(`${schemaClean}.${tableClean}`);
        if (targetTable) {
          if (colClean === '*') continue;
          const colSet = new Set(targetTable.columns.map(c => c.name.toLowerCase()));
          if (!colSet.has(colClean)) {
            const tableLabel = `"${targetTable.schemaName || 'public'}"."${targetTable.tableName}"`;
            if (!invalidColumns.some(c => c.column.toLowerCase() === colClean && c.table === tableLabel)) {
              invalidColumns.push({
                table: tableLabel,
                column: colRaw,
                reason: `Column '${colRaw}' does not exist in table '${targetTable.tableName}'. Available columns: [${targetTable.columns.map(c => c.name).join(', ')}]`
              });
            }
          }
        }
      } else {
        // 2-part: qualifier.column (e.g. c.id, customers.fake_col, cte.sales)
        const qualifierClean = cleanId(p2);
        const colClean = cleanId(p3);
        const colRaw = rawId(p3);

        // Check if qualifier.col is schema.table in tableMap (e.g. public.customers in FROM public.customers)
        if (tableMap.has(`${qualifierClean}.${colClean}`)) {
          continue;
        }

        const targetRel = aliasToRelation.get(qualifierClean) || allRelations.get(qualifierClean);
        if (targetRel) {
          if (colClean === '*' || targetRel.hasWildcard) continue;
          if (!targetRel.columns.has(colClean)) {
            const tableLabel = targetRel.schemaName ? `"${targetRel.schemaName}"."${targetRel.name}"` : targetRel.name;
            if (!invalidColumns.some(c => c.column.toLowerCase() === colClean && c.table === tableLabel)) {
              invalidColumns.push({
                table: tableLabel,
                column: colRaw,
                reason: `Column '${colRaw}' does not exist in ${targetRel.relationType.replace('_', ' ')} '${targetRel.name}'. Available columns: [${Array.from(targetRel.columns).join(', ')}]`
              });
            }
          }
        }
      }
    }
  }

  /**
   * Validates generated SQL against verified schema tables, views, CTEs, and column definitions
   */
  public static validate(
    sql: string,
    knownTables: TableSchemaContext[]
  ): SchemaValidationResult {
    const invalidTables: string[] = [];
    const invalidColumns: { table?: string; column: string; reason: string }[] = [];

    // 1. Map physical tables and views
    const tableMap = new Map<string, TableSchemaContext>();
    const allRelations = new Map<string, RelationSchema>();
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

      const relSchema: RelationSchema = {
        name: t.tableName,
        cleanName: lowerTable,
        relationType: isView ? 'view' : 'physical_table',
        columns: new Set(t.columns.map(c => c.name.toLowerCase())),
        hasWildcard: false,
        schemaName: t.schemaName
      };

      allRelations.set(lowerTable, relSchema);
      allRelations.set(lowerFull, relSchema);
    }

    // 2. Parse query structure with SqlParser
    const parsed: ParsedSqlQuery = SqlParser.parse(sql, knownTables);
    const cteNames = new Set(parsed.ctes.map(c => c.name.toLowerCase()));
    const columnAliases = new Set(parsed.columnAliases.map(a => a.toLowerCase()));

    const detectedPhysicalTables: string[] = [];
    const detectedViews: string[] = [];
    const detectedCtes: string[] = [];
    const detectedSubqueries: string[] = [];

    // 3. Process CTEs in declaration order (for chained CTE support)
    for (const cte of parsed.ctes) {
      const cteLower = cte.name.toLowerCase();
      if (!detectedCtes.includes(cteLower)) detectedCtes.push(cteLower);

      // Check relations referenced inside CTE body
      const cteFromJoinRegex = /\b(?:from|join)\s+([a-zA-Z0-9_".`\[\]]+)(?:\s+(?:as\s+)?([a-zA-Z0-9_"`\[\]]+))?/gi;
      let cteFjMatch: RegExpExecArray | null;
      const cteAliasToRel = new Map<string, RelationSchema>();
      const cteScopeRelations: RelationSchema[] = [];

      while ((cteFjMatch = cteFromJoinRegex.exec(cte.body)) !== null) {
        const rawRel = cteFjMatch[1];
        const rawAlias = cteFjMatch[2];
        if (rawRel.startsWith('(') || COMMON_SQL_KEYWORDS.has(cleanId(rawRel))) continue;

        const cleanRel = cleanId(rawRel);
        const cleanAlias = rawAlias ? cleanId(rawAlias) : undefined;
        const matched = allRelations.get(cleanRel);

        if (matched) {
          if (matched.relationType === 'view') {
            if (!detectedViews.includes(matched.cleanName)) detectedViews.push(matched.cleanName);
          } else if (matched.relationType === 'physical_table') {
            const fullName = matched.schemaName ? `${matched.schemaName.toLowerCase()}.${matched.cleanName}` : matched.cleanName;
            if (!detectedPhysicalTables.includes(fullName)) detectedPhysicalTables.push(fullName);
            if (!detectedPhysicalTables.includes(matched.cleanName)) detectedPhysicalTables.push(matched.cleanName);
          } else if (matched.relationType === 'cte') {
            if (!detectedCtes.includes(matched.cleanName)) detectedCtes.push(matched.cleanName);
          }

          cteAliasToRel.set(matched.cleanName, matched);
          if (matched.schemaName) cteAliasToRel.set(`${matched.schemaName.toLowerCase()}.${matched.cleanName}`, matched);
          if (cleanAlias && !COMMON_SQL_KEYWORDS.has(cleanAlias)) cteAliasToRel.set(cleanAlias, matched);
          if (!cteScopeRelations.includes(matched)) cteScopeRelations.push(matched);
        } else {
          const rawClean = rawId(rawRel);
          if (!invalidTables.includes(rawClean)) invalidTables.push(rawClean);
        }
      }

      // Validate qualified columns inside CTE body
      this.validateQualifiedColumns(cte.body, cteAliasToRel, tableMap, allRelations, invalidColumns);

      // Validate unqualified columns inside CTE body
      if (cteScopeRelations.length > 0) {
        const cteAvailCols = new Set<string>();
        for (const r of cteScopeRelations) {
          for (const c of r.columns) cteAvailCols.add(c);
        }

        const cteScopeNames = new Set<string>();
        for (const r of cteScopeRelations) {
          cteScopeNames.add(r.cleanName);
          if (r.schemaName) cteScopeNames.add(r.schemaName.toLowerCase());
        }
        for (const [k] of cteAliasToRel.entries()) cteScopeNames.add(k);

        const cteAliases = new Set<string>();
        const asRegex = /\bas\s+([a-zA-Z0-9_"`\[\]]+)\b/gi;
        let m: RegExpExecArray | null;
        while ((m = asRegex.exec(cte.body)) !== null) {
          const a = cleanId(m[1]);
          if (!COMMON_SQL_KEYWORDS.has(a)) cteAliases.add(a);
        }

        const { maskedSql: cteMasked } = SqlParser.maskCommentsAndLiterals(cte.body);
        const candCols = this.extractUnqualifiedColumns(cteMasked, cteScopeNames, cteAliases);

        for (const cand of candCols) {
          if (cand.col === '*') continue;
          if (cand.isOrderBy && cteAliases.has(cand.col)) continue;

          if (!cteAvailCols.has(cand.col)) {
            if (!invalidColumns.some(c => c.column.toLowerCase() === cand.col)) {
              const primaryRel = cteScopeRelations[0];
              const tableLabel = primaryRel?.schemaName ? `"${primaryRel.schemaName}"."${primaryRel.name}"` : primaryRel?.name;
              invalidColumns.push({
                table: tableLabel,
                column: cand.raw,
                reason: `Column '${cand.raw}' does not exist in CTE source relation '${primaryRel?.name}'. Available columns: [${Array.from(cteAvailCols).join(', ')}]`
              });
            }
          }
        }
      }

      // Register CTE output schema
      let cteColumns: Set<string>;
      let hasWildcard = false;

      if (cte.columns && cte.columns.length > 0) {
        cteColumns = new Set(cte.columns.map(c => cleanId(c)));
      } else {
        const derived = this.extractProjectionOutput(cte.body, allRelations);
        cteColumns = derived.columns;
        hasWildcard = derived.hasWildcard;
      }

      const cteRelSchema: RelationSchema = {
        name: cte.name,
        cleanName: cteLower,
        relationType: 'cte',
        columns: cteColumns,
        hasWildcard
      };

      allRelations.set(cteLower, cteRelSchema);
    }

    // 4. Process subqueries in main query
    const subqueryRegex = /\b(?:from|join)\s*\(\s*(select[\s\S]+?)\)\s*(?:as\s+)?([a-zA-Z0-9_"`\[\]]+)/gi;
    let subMatch: RegExpExecArray | null;
    const aliasToMainRelation = new Map<string, RelationSchema>();
    const relationsInMainScope: RelationSchema[] = [];

    while ((subMatch = subqueryRegex.exec(parsed.mainQuerySql)) !== null) {
      const subqBody = subMatch[1];
      const aliasName = cleanId(subMatch[2]);
      if (!COMMON_SQL_KEYWORDS.has(aliasName)) {
        if (!detectedSubqueries.includes(aliasName)) detectedSubqueries.push(aliasName);

        const derived = this.extractProjectionOutput(subqBody, allRelations);
        const subRelSchema: RelationSchema = {
          name: aliasName,
          cleanName: aliasName,
          relationType: 'subquery',
          columns: derived.columns,
          hasWildcard: derived.hasWildcard
        };
        allRelations.set(aliasName, subRelSchema);
        aliasToMainRelation.set(aliasName, subRelSchema);
        if (!relationsInMainScope.includes(subRelSchema)) relationsInMainScope.push(subRelSchema);
      }
    }

    // 5. Process relations in FROM / JOIN of main query
    const mainFromJoinRegex = /\b(?:from|join)\s+([a-zA-Z0-9_".`\[\]]+)(?:\s+(?:as\s+)?([a-zA-Z0-9_"`\[\]]+))?/gi;
    let mainRelMatch: RegExpExecArray | null;
    while ((mainRelMatch = mainFromJoinRegex.exec(parsed.mainQuerySql)) !== null) {
      const rawRel = mainRelMatch[1];
      const rawAlias = mainRelMatch[2];
      if (rawRel.startsWith('(') || COMMON_SQL_KEYWORDS.has(cleanId(rawRel))) continue;

      const cleanRel = cleanId(rawRel);
      const cleanAlias = rawAlias ? cleanId(rawAlias) : undefined;
      const matched = allRelations.get(cleanRel);

      if (matched) {
        if (matched.relationType === 'view') {
          if (!detectedViews.includes(matched.cleanName)) detectedViews.push(matched.cleanName);
        } else if (matched.relationType === 'physical_table') {
          const fullName = matched.schemaName ? `${matched.schemaName.toLowerCase()}.${matched.cleanName}` : matched.cleanName;
          if (!detectedPhysicalTables.includes(fullName)) detectedPhysicalTables.push(fullName);
          if (!detectedPhysicalTables.includes(matched.cleanName)) detectedPhysicalTables.push(matched.cleanName);
        } else if (matched.relationType === 'cte') {
          if (!detectedCtes.includes(matched.cleanName)) detectedCtes.push(matched.cleanName);
        }

        aliasToMainRelation.set(matched.cleanName, matched);
        if (matched.schemaName) aliasToMainRelation.set(`${matched.schemaName.toLowerCase()}.${matched.cleanName}`, matched);
        if (cleanAlias && !COMMON_SQL_KEYWORDS.has(cleanAlias)) aliasToMainRelation.set(cleanAlias, matched);
        if (!relationsInMainScope.includes(matched)) relationsInMainScope.push(matched);
      } else {
        const rawClean = rawId(rawRel);
        if (!invalidTables.includes(rawClean)) invalidTables.push(rawClean);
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

    // 6. Validate qualified columns in main query
    this.validateQualifiedColumns(parsed.mainQuerySql, aliasToMainRelation, tableMap, allRelations, invalidColumns);

    // 7. Validate unqualified columns in main query
    if (relationsInMainScope.length > 0) {
      const availableColumns = new Set<string>();
      for (const rel of relationsInMainScope) {
        for (const c of rel.columns) availableColumns.add(c);
      }

      const scopeNames = new Set<string>();
      for (const rel of relationsInMainScope) {
        scopeNames.add(rel.cleanName);
        if (rel.schemaName) scopeNames.add(rel.schemaName.toLowerCase());
      }
      for (const [k] of aliasToMainRelation.entries()) scopeNames.add(k);

      const { maskedSql: mainMasked } = SqlParser.maskCommentsAndLiterals(parsed.mainQuerySql);
      const candidateCols = this.extractUnqualifiedColumns(mainMasked, scopeNames, columnAliases);

      for (const cand of candidateCols) {
        if (cand.col === '*') continue;
        if (cand.isOrderBy && columnAliases.has(cand.col)) continue;

        if (!availableColumns.has(cand.col)) {
          if (!invalidColumns.some(c => c.column.toLowerCase() === cand.col)) {
            const primaryRel = relationsInMainScope[0];
            const tableLabel = primaryRel?.schemaName ? `"${primaryRel.schemaName}"."${primaryRel.name}"` : primaryRel?.name;
            const availableList = Array.from(availableColumns).join(', ');
            invalidColumns.push({
              table: tableLabel,
              column: cand.raw,
              reason: `Column '${cand.raw}' does not exist in table '${primaryRel?.name || 'referenced relation'}'. Available columns: [${availableList}]`
            });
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

  /**
   * Derives output columns from a SELECT statement projection
   */
  public static extractProjectionOutput(
    selectBody: string,
    availableRelations: Map<string, RelationSchema>
  ): { columns: Set<string>; hasWildcard: boolean } {
    const columns = new Set<string>();
    let hasWildcard = false;

    const trimmed = selectBody.trim();
    const selectMatch = trimmed.match(/^\s*select\s+(?:distinct\s+)?/i);
    if (!selectMatch) return { columns, hasWildcard: true };

    const afterSelect = trimmed.substring(selectMatch[0].length);

    // Find FROM at depth 0
    let depth = 0;
    let fromPos = -1;
    for (let i = 0; i < afterSelect.length; i++) {
      if (afterSelect[i] === '(') depth++;
      else if (afterSelect[i] === ')') depth = Math.max(0, depth - 1);
      else if (depth === 0 && /^from\b/i.test(afterSelect.substring(i))) {
        fromPos = i;
        break;
      }
    }

    const projString = fromPos !== -1 ? afterSelect.substring(0, fromPos) : afterSelect;

    // Split projection items by comma at depth 0
    const items: string[] = [];
    let itemStart = 0;
    depth = 0;
    for (let i = 0; i < projString.length; i++) {
      if (projString[i] === '(') depth++;
      else if (projString[i] === ')') depth = Math.max(0, depth - 1);
      else if (depth === 0 && projString[i] === ',') {
        items.push(projString.substring(itemStart, i).trim());
        itemStart = i + 1;
      }
    }
    if (itemStart < projString.length) {
      items.push(projString.substring(itemStart).trim());
    }

    // Find source relations in FROM and JOIN clauses of this SELECT statement
    const fromSection = fromPos !== -1 ? afterSelect.substring(fromPos) : '';
    const sourceRelations: RelationSchema[] = [];
    const fromJoinRegex = /\b(?:from|join)\s+([a-zA-Z0-9_".`\[\]]+)/gi;
    let fjMatch: RegExpExecArray | null;
    while ((fjMatch = fromJoinRegex.exec(fromSection)) !== null) {
      const cleanRel = cleanId(fjMatch[1]);
      const found = availableRelations.get(cleanRel);
      if (found && !sourceRelations.includes(found)) {
        sourceRelations.push(found);
      }
    }

    for (const item of items) {
      const trimmedItem = item.trim();
      if (trimmedItem === '*' || trimmedItem.endsWith('.*')) {
        if (sourceRelations.length > 0) {
          for (const sRel of sourceRelations) {
            for (const c of sRel.columns) {
              columns.add(c);
            }
          }
        } else {
          hasWildcard = true;
        }
        continue;
      }

      // Check for alias: expr AS alias or expr alias
      const asMatch = trimmedItem.match(/\s+as\s+([a-zA-Z0-9_"`\[\]]+)$/i) ||
                      trimmedItem.match(/\s+([a-zA-Z0-9_"`\[\]]+)$/);
      if (asMatch) {
        const aliasClean = cleanId(asMatch[1]);
        if (!COMMON_SQL_KEYWORDS.has(aliasClean)) {
          columns.add(aliasClean);
          continue;
        }
      }

      // If it's a direct column reference: [rel.]col
      const colMatch = trimmedItem.match(/^(?:[a-zA-Z0-9_"`\[\]]+\.)?([a-zA-Z0-9_"`\[\]]+)$/);
      if (colMatch) {
        const colClean = cleanId(colMatch[1]);
        if (!COMMON_SQL_KEYWORDS.has(colClean)) {
          columns.add(colClean);
        }
      }
    }

    return { columns, hasWildcard };
  }

  /**
   * Extracts unqualified column tokens from a SQL query
   */
  private static extractUnqualifiedColumns(
    sql: string,
    scopeRelationNames: Set<string>,
    knownSelectAliases: Set<string>
  ): { col: string; raw: string; isOrderBy: boolean }[] {
    const candidates: { col: string; raw: string; isOrderBy: boolean }[] = [];
    const tokenRegex = /\b([a-zA-Z_][a-zA-Z0-9_]*)\b/g;
    let match: RegExpExecArray | null;

    const orderByPos = sql.search(/\border\s+by\b/i);

    while ((match = tokenRegex.exec(sql)) !== null) {
      const rawWord = match[1];
      const lower = rawWord.toLowerCase();
      const idx = match.index;
      const endIdx = idx + rawWord.length;

      // 1. Preceded by dot (c.id, "customers"."id"): skip qualified column
      if (this.isPrecededByDot(sql, idx)) continue;

      // 2. Followed by dot (c.id, public.customers): skip qualifier/schema
      if (this.isFollowedByDot(sql, endIdx)) continue;

      // 3. Followed by ( : function call (COUNT, SUM, etc.)
      if (this.isFollowedByParen(sql, endIdx)) continue;

      // 4. Preceded by AS : alias definition
      const subBefore = sql.substring(0, idx).trimEnd();
      if (/\bas$/i.test(subBefore)) continue;

      // 5. String literal placeholders, internal tokens, numbers
      if (lower.startsWith('__str_lit_') || lower.startsWith('__') || /^\d+$/.test(lower)) continue;

      // 6. SQL keywords and SQL functions
      if (COMMON_SQL_KEYWORDS.has(lower) || SQL_FUNCTIONS.has(lower)) continue;

      // 7. Relation names and schema names in scope
      if (scopeRelationNames.has(lower)) continue;

      const isOrderBy = orderByPos !== -1 && idx > orderByPos;
      candidates.push({ col: lower, raw: rawWord, isOrderBy });
    }

    return candidates;
  }
}
