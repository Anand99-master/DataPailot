import { TableSchemaContext } from './SchemaContextService';

export type SqlRelationType = 'physical_table' | 'view' | 'cte' | 'subquery_alias';

export interface SqlRelationReference {
  rawName: string;
  cleanName: string;
  type: SqlRelationType;
  alias?: string;
  scope?: string;
  schemaTable?: TableSchemaContext;
  cteDefinition?: CteDefinition;
}

export interface SqlColumnReference {
  column: string;
  qualifier?: string;
  isColumnAlias: boolean;
  relationType?: SqlRelationType;
}

export interface CteDefinition {
  name: string;
  columns?: string[];
  body: string;
  startPos?: number;
  endPos?: number;
  referencedRelations?: string[];
}

export interface CompoundBranch {
  branchIndex: number;
  sql: string;
  operatorBefore?: string; // e.g. 'UNION', 'UNION ALL', 'INTERSECT', 'EXCEPT', 'MINUS'
  operatorAfter?: string;
  hasOrderBy: boolean;
  orderByClause?: string;
  hasLimit: boolean;
  limitClause?: string;
  hasTop: boolean;
  topClause?: string;
  hasFetch: boolean;
  fetchClause?: string;
  isParenthesized: boolean;
  isSubqueryWrapped: boolean;
}

export interface ParsedSqlQuery {
  originalSql: string;
  sanitizedSql: string;
  withClause?: string;
  ctes: CteDefinition[];
  mainQuerySql: string;
  compoundOperators: string[];
  branches: CompoundBranch[];
  trailingOrderBy?: string;
  trailingLimit?: string;
  relations: SqlRelationReference[];
  columns: SqlColumnReference[];
  columnAliases: string[];
  subqueryAliases: string[];
  hasInvalidBranchOrderingOrLimit: boolean;
  invalidBranchIndices: number[];
}

export const COMMON_SQL_KEYWORDS = new Set([
  'select', 'from', 'where', 'join', 'inner', 'left', 'right', 'full', 'outer', 'cross',
  'on', 'group', 'by', 'having', 'order', 'limit', 'offset', 'asc', 'desc', 'nulls', 'first', 'last',
  'as', 'and', 'or', 'not', 'in', 'is', 'null', 'between', 'like', 'ilike', 'similar', 'to',
  'case', 'when', 'then', 'else', 'end', 'with', 'recursive', 'union', 'all', 'intersect', 'except', 'minus',
  'distinct', 'count', 'sum', 'avg', 'min', 'max', 'coalesce', 'nullif', 'greatest', 'least',
  'date_trunc', 'extract', 'date_part', 'now', 'current_date', 'current_timestamp', 'age',
  'to_char', 'to_date', 'to_number', 'concat', 'substring', 'trim', 'lower', 'upper', 'round', 'floor', 'ceil',
  'row_number', 'rank', 'dense_rank', 'ntile', 'lag', 'lead', 'first_value', 'last_value', 'over', 'partition',
  'cast', 'true', 'false', 'exists', 'any', 'interval', 'text', 'integer', 'numeric', 'date', 'timestamp', 'boolean',
  'fetch', 'next', 'rows', 'only', 'top'
]);

export class SqlParser {
  public static cleanIdentifier(id: string): string {
    if (!id) return '';
    let s = id.trim();
    if ((s.startsWith('"') && s.endsWith('"')) ||
        (s.startsWith('`') && s.endsWith('`')) ||
        (s.startsWith('[') && s.endsWith(']'))) {
      s = s.substring(1, s.length - 1);
    }
    return s.replace(/["`\[\]]/g, '').toLowerCase();
  }

  public static rawIdentifier(id: string): string {
    if (!id) return '';
    let s = id.trim();
    if ((s.startsWith('"') && s.endsWith('"')) ||
        (s.startsWith('`') && s.endsWith('`')) ||
        (s.startsWith('[') && s.endsWith(']'))) {
      s = s.substring(1, s.length - 1);
    }
    return s.replace(/["`\[\]]/g, '');
  }

  /**
   * Strips SQL comments and preserves/masks string literals to prevent syntax false-positives
   */
  public static maskCommentsAndLiterals(sql: string): {
    maskedSql: string;
    literals: string[];
    unmask: (s: string) => string;
  } {
    const literals: string[] = [];

    // 1. Strip line comments (-- ...) and block comments (/* ... */)
    // Be careful not to strip -- inside string literals
    let inString = false;
    let inLineComment = false;
    let inBlockComment = false;
    let out = '';

    for (let i = 0; i < sql.length; i++) {
      const char = sql[i];
      const nextChar = i + 1 < sql.length ? sql[i + 1] : '';

      if (inString) {
        if (char === "'") {
          // Escaped quote '' in SQL
          if (nextChar === "'") {
            out += "''";
            i++;
            continue;
          }
          inString = false;
          out += char;
        } else {
          out += char;
        }
      } else if (inLineComment) {
        if (char === '\n' || char === '\r') {
          inLineComment = false;
          out += char;
        } else {
          out += ' ';
        }
      } else if (inBlockComment) {
        if (char === '*' && nextChar === '/') {
          inBlockComment = false;
          out += '  ';
          i++;
        } else {
          out += (char === '\n' || char === '\r') ? char : ' ';
        }
      } else {
        if (char === "'" ) {
          inString = true;
          out += char;
        } else if (char === '-' && nextChar === '-') {
          inLineComment = true;
          out += '  ';
          i++;
        } else if (char === '/' && nextChar === '*') {
          inBlockComment = true;
          out += '  ';
          i++;
        } else {
          out += char;
        }
      }
    }

    // 2. Mask string literals '...' with __STR_LIT_N__
    const maskedSql = out.replace(/'(?:''|[^'])*'/g, (match) => {
      const token = `__STR_LIT_${literals.length}__`;
      literals.push(match);
      return token;
    });

    const unmask = (str: string): string => {
      let restored = str;
      for (let i = 0; i < literals.length; i++) {
        restored = restored.replace(new RegExp(`__STR_LIT_${i}__`, 'g'), literals[i]);
      }
      return restored;
    };

    return { maskedSql, literals, unmask };
  }

  /**
   * Parses WITH clauses and extracts all CTE definitions
   */
  public static parseCtes(maskedSql: string): {
    ctes: CteDefinition[];
    withClause?: string;
    mainQuerySql: string;
  } {
    const trimmed = maskedSql.trim();
    const withMatch = trimmed.match(/^with\s+(?:recursive\s+)?/i);

    if (!withMatch) {
      return {
        ctes: [],
        mainQuerySql: trimmed
      };
    }

    const ctes: CteDefinition[] = [];
    let idx = withMatch[0].length;
    let withClauseEnd = -1;

    while (idx < trimmed.length) {
      // Skip whitespace
      while (idx < trimmed.length && /\s/.test(trimmed[idx])) idx++;
      if (idx >= trimmed.length) break;

      // Match CTE name and optional columns: cte_name [(col1, col2)] AS (
      const cteHeaderMatch = trimmed.substring(idx).match(/^([a-zA-Z0-9_"]+)(?:\s*\(([^)]+)\))?\s+as\s*\(/i);
      if (!cteHeaderMatch) {
        break;
      }

      const rawCteName = cteHeaderMatch[1];
      const cteName = rawCteName.replace(/"/g, '').toLowerCase();
      const columnList = cteHeaderMatch[2]
        ? cteHeaderMatch[2].split(',').map(c => c.trim().replace(/"/g, '').toLowerCase())
        : undefined;

      const headerLen = cteHeaderMatch[0].length;
      const bodyStart = idx + headerLen;

      // Find matching closing parenthesis
      let depth = 1;
      let bodyEnd = bodyStart;
      while (bodyEnd < trimmed.length && depth > 0) {
        if (trimmed[bodyEnd] === '(') depth++;
        else if (trimmed[bodyEnd] === ')') depth--;
        bodyEnd++;
      }

      const cteBody = trimmed.substring(bodyStart, bodyEnd - 1).trim();
      ctes.push({
        name: cteName,
        columns: columnList,
        body: cteBody,
        startPos: idx,
        endPos: bodyEnd
      });

      idx = bodyEnd;
      // Skip whitespace
      while (idx < trimmed.length && /\s/.test(trimmed[idx])) idx++;

      if (idx < trimmed.length && trimmed[idx] === ',') {
        // Next CTE in comma-separated chain
        idx++;
      } else {
        // End of WITH clause!
        withClauseEnd = idx;
        break;
      }
    }

    const withClause = withClauseEnd !== -1 ? trimmed.substring(0, withClauseEnd).trim() : undefined;
    const mainQuerySql = withClauseEnd !== -1 ? trimmed.substring(withClauseEnd).trim() : trimmed;

    return {
      ctes,
      withClause,
      mainQuerySql
    };
  }

  /**
   * Splits a query into compound branches (connected by UNION, UNION ALL, INTERSECT, EXCEPT, MINUS)
   * while correctly respecting parenthesis depth.
   */
  public static parseCompoundBranches(mainQuerySql: string): {
    branches: CompoundBranch[];
    compoundOperators: string[];
    trailingOrderBy?: string;
    trailingLimit?: string;
  } {
    const branches: CompoundBranch[] = [];
    let compoundOperators: string[] = [];

    // Tokenize/scan at depth 0 for compound operators
    const tokens: { operator: string; start: number; end: number }[] = [];
    let depth = 0;

    const opRegex = /\b(union\s+all|union|intersect|except|minus)\b/gi;
    let match: RegExpExecArray | null;

    // Build map of top-level depths
    let i = 0;
    while (i < mainQuerySql.length) {
      if (mainQuerySql[i] === '(') {
        depth++;
        i++;
      } else if (mainQuerySql[i] === ')') {
        depth = Math.max(0, depth - 1);
        i++;
      } else if (depth === 0) {
        // Check if substring starts with a compound operator
        const sub = mainQuerySql.substring(i);
        const opMatch = sub.match(/^(union\s+all|union|intersect|except|minus)\b/i);
        if (opMatch) {
          tokens.push({
            operator: opMatch[1].toUpperCase().replace(/\s+/g, ' '),
            start: i,
            end: i + opMatch[0].length
          });
          i += opMatch[0].length;
        } else {
          i++;
        }
      } else {
        i++;
      }
    }

    if (tokens.length === 0) {
      // Single branch (not a compound query)
      const singleBranch = this.analyzeBranch(mainQuerySql, 0);
      return {
        branches: [singleBranch],
        compoundOperators: []
      };
    }

    compoundOperators = tokens.map(t => t.operator);

    let prevEnd = 0;
    for (let bIdx = 0; bIdx <= tokens.length; bIdx++) {
      const branchStart = prevEnd;
      const branchEnd = bIdx < tokens.length ? tokens[bIdx].start : mainQuerySql.length;
      const branchSql = mainQuerySql.substring(branchStart, branchEnd).trim();

      const branch = this.analyzeBranch(
        branchSql,
        bIdx,
        bIdx > 0 ? tokens[bIdx - 1].operator : undefined,
        bIdx < tokens.length ? tokens[bIdx].operator : undefined
      );

      branches.push(branch);

      if (bIdx < tokens.length) {
        prevEnd = tokens[bIdx].end;
      }
    }

    // Check for trailing ORDER BY / LIMIT on the compound query
    let trailingOrderBy: string | undefined;
    let trailingLimit: string | undefined;

    const lastBranch = branches[branches.length - 1];
    if (lastBranch && lastBranch.hasOrderBy) {
      trailingOrderBy = lastBranch.orderByClause;
    }
    if (lastBranch && lastBranch.hasLimit) {
      trailingLimit = lastBranch.limitClause;
    }

    return {
      branches,
      compoundOperators,
      trailingOrderBy,
      trailingLimit
    };
  }

  /**
   * Analyzes an individual branch for ORDER BY, LIMIT, TOP, FETCH, and isolation status
   */
  private static analyzeBranch(
    branchSql: string,
    branchIndex: number,
    operatorBefore?: string,
    operatorAfter?: string
  ): CompoundBranch {
    const trimmed = branchSql.trim();

    // Check if branch is already fully enclosed in outer parentheses: (SELECT ...)
    const isParenthesized = this.isEnclosedInParens(trimmed);
    const isSubqueryWrapped = /^\s*select\s+[\s\S]+\s+from\s*\(\s*select\b/i.test(trimmed);

    // Look for top-level ORDER BY and LIMIT inside this branch (depth === 0)
    const { hasOrderBy, orderByClause, hasLimit, limitClause, hasTop, topClause, hasFetch, fetchClause } =
      this.extractBranchClauses(trimmed);

    return {
      branchIndex,
      sql: trimmed,
      operatorBefore,
      operatorAfter,
      hasOrderBy,
      orderByClause,
      hasLimit,
      limitClause,
      hasTop,
      topClause,
      hasFetch,
      fetchClause,
      isParenthesized,
      isSubqueryWrapped
    };
  }

  private static isEnclosedInParens(sql: string): boolean {
    if (!sql.startsWith('(') || !sql.endsWith(')')) return false;
    let depth = 0;
    for (let i = 0; i < sql.length; i++) {
      if (sql[i] === '(') depth++;
      else if (sql[i] === ')') {
        depth--;
        if (depth === 0 && i < sql.length - 1) {
          return false; // Closed before end
        }
      }
    }
    return depth === 0;
  }

  private static extractBranchClauses(sql: string): {
    hasOrderBy: boolean;
    orderByClause?: string;
    hasLimit: boolean;
    limitClause?: string;
    hasTop: boolean;
    topClause?: string;
    hasFetch: boolean;
    fetchClause?: string;
  } {
    // Scan at depth 0
    let depth = 0;
    let orderByPos = -1;
    let limitPos = -1;
    let fetchPos = -1;

    for (let i = 0; i < sql.length; i++) {
      if (sql[i] === '(') depth++;
      else if (sql[i] === ')') depth = Math.max(0, depth - 1);
      else if (depth === 0) {
        const sub = sql.substring(i);
        if (/^order\s+by\b/i.test(sub) && orderByPos === -1) {
          orderByPos = i;
        } else if (/^limit\b/i.test(sub) && limitPos === -1) {
          limitPos = i;
        } else if (/^fetch\s+(?:first|next)\b/i.test(sub) && fetchPos === -1) {
          fetchPos = i;
        }
      }
    }

    const topMatch = sql.match(/^\s*select\s+(?:distinct\s+)?top\s+(\d+|\([^)]+\))\b/i);
    const hasTop = Boolean(topMatch);
    const topClause = topMatch ? topMatch[0] : undefined;

    const hasOrderBy = orderByPos !== -1;
    let orderByClause: string | undefined;
    if (hasOrderBy) {
      const endPos = limitPos !== -1 && limitPos > orderByPos ? limitPos : fetchPos !== -1 && fetchPos > orderByPos ? fetchPos : sql.length;
      orderByClause = sql.substring(orderByPos, endPos).trim();
    }

    const hasLimit = limitPos !== -1;
    let limitClause: string | undefined;
    if (hasLimit) {
      limitClause = sql.substring(limitPos).trim();
    }

    const hasFetch = fetchPos !== -1;
    let fetchClause: string | undefined;
    if (hasFetch) {
      fetchClause = sql.substring(fetchPos).trim();
    }

    return {
      hasOrderBy,
      orderByClause,
      hasLimit,
      limitClause,
      hasTop,
      topClause,
      hasFetch,
      fetchClause
    };
  }

  /**
   * Complete parser: extracts CTEs, compound query branches, relations, aliases, and flags
   */
  public static parse(sql: string, knownTables: TableSchemaContext[] = []): ParsedSqlQuery {
    const { maskedSql, literals, unmask } = this.maskCommentsAndLiterals(sql);
    const { ctes, withClause, mainQuerySql } = this.parseCtes(maskedSql);
    const { branches, compoundOperators, trailingOrderBy, trailingLimit } = this.parseCompoundBranches(mainQuerySql);

    const cteNames = new Set(ctes.map(c => c.name.toLowerCase()));
    const relations: SqlRelationReference[] = [];
    const subqueryAliases: string[] = [];
    const columnAliases: string[] = [];
    const columns: SqlColumnReference[] = [];

    // Table map lookup for physical schema
    const tableMap = new Map<string, TableSchemaContext>();
    for (const t of knownTables) {
      tableMap.set(t.tableName.toLowerCase(), t);
      tableMap.set(`${t.schemaName.toLowerCase()}.${t.tableName.toLowerCase()}`, t);
    }

    // 1. Extract subquery aliases: FROM ( ... ) [AS] alias
    // Or JOIN ( ... ) [AS] alias
    const subqueryRegex = /\b(?:from|join)\s*\(\s*([\s\S]+?)\)\s*(?:as\s+)?([a-zA-Z0-9_"`\[\]]+)/gi;
    let subMatch: RegExpExecArray | null;
    while ((subMatch = subqueryRegex.exec(maskedSql)) !== null) {
      const aliasName = SqlParser.cleanIdentifier(subMatch[2]);
      if (!COMMON_SQL_KEYWORDS.has(aliasName)) {
        subqueryAliases.push(aliasName);
        relations.push({
          rawName: aliasName,
          cleanName: aliasName,
          type: 'subquery_alias',
          alias: aliasName
        });
      }
    }

    // 2. Extract column aliases: AS col_alias
    const colAliasRegex = /\bas\s+([a-zA-Z0-9_"`\[\]]+)\b/gi;
    let colMatch: RegExpExecArray | null;
    while ((colMatch = colAliasRegex.exec(maskedSql)) !== null) {
      const alias = SqlParser.cleanIdentifier(colMatch[1]);
      if (!COMMON_SQL_KEYWORDS.has(alias)) {
        columnAliases.push(alias);
      }
    }

    // 3. Extract FROM and JOIN relations
    const fromJoinRegex = /\b(?:from|join)\s+([a-zA-Z0-9_".`\[\]]+)(?:\s+(?:as\s+)?([a-zA-Z0-9_"`\[\]]+))?/gi;
    let relMatch: RegExpExecArray | null;
    while ((relMatch = fromJoinRegex.exec(maskedSql)) !== null) {
      const rawRel = relMatch[1];
      const rawAlias = relMatch[2];

      if (rawRel.startsWith('(') || COMMON_SQL_KEYWORDS.has(SqlParser.cleanIdentifier(rawRel))) {
        continue;
      }

      const cleanRel = SqlParser.cleanIdentifier(rawRel);
      const cleanAlias = rawAlias ? SqlParser.cleanIdentifier(rawAlias) : undefined;

      // Classify relation type
      let type: SqlRelationType = 'physical_table';
      let schemaTable: TableSchemaContext | undefined;
      let cteDef: CteDefinition | undefined;

      if (cteNames.has(cleanRel)) {
        type = 'cte';
        cteDef = ctes.find(c => c.name.toLowerCase() === cleanRel);
      } else if (subqueryAliases.includes(cleanRel)) {
        type = 'subquery_alias';
      } else {
        const matched = tableMap.get(cleanRel);
        if (matched) {
          schemaTable = matched;
          type = (matched.tableType === 'VIEW' || (matched as any).table_type === 'VIEW') ? 'view' : 'physical_table';
        } else {
          type = 'physical_table';
        }
      }

      relations.push({
        rawName: rawRel,
        cleanName: cleanRel,
        type,
        alias: cleanAlias && !COMMON_SQL_KEYWORDS.has(cleanAlias) ? cleanAlias : undefined,
        schemaTable,
        cteDefinition: cteDef
      });
    }

    // 4. Detect invalid branch-level ORDER BY or LIMIT in compound queries
    // Specifically: In compound queries (branches.length > 1), if any branch BEFORE a compound operator
    // contains an unparenthesized/unisolated ORDER BY or LIMIT.
    const invalidBranchIndices: number[] = [];
    if (branches.length > 1) {
      for (let idx = 0; idx < branches.length - 1; idx++) {
        const branch = branches[idx];
        if (!branch.isParenthesized && !branch.isSubqueryWrapped) {
          if (branch.hasOrderBy || branch.hasLimit || branch.hasTop || branch.hasFetch) {
            invalidBranchIndices.push(idx);
          }
        }
      }

      // Check if last branch has a branch-level limit when preceding branches exist
      const last = branches[branches.length - 1];
      if (last && (last.hasLimit || last.hasTop || last.hasFetch) && !last.isParenthesized && !last.isSubqueryWrapped) {
        // If the preceding branches needed branch limits, the last branch limit may also be branch-specific
        if (invalidBranchIndices.length > 0) {
          invalidBranchIndices.push(branches.length - 1);
        }
      }
    }

    return {
      originalSql: sql,
      sanitizedSql: unmask(maskedSql),
      withClause: withClause ? unmask(withClause) : undefined,
      ctes: ctes.map(c => ({ ...c, body: unmask(c.body) })),
      mainQuerySql: unmask(mainQuerySql),
      compoundOperators,
      branches: branches.map(b => ({
        ...b,
        sql: unmask(b.sql),
        orderByClause: b.orderByClause ? unmask(b.orderByClause) : undefined,
        limitClause: b.limitClause ? unmask(b.limitClause) : undefined
      })),
      trailingOrderBy: trailingOrderBy ? unmask(trailingOrderBy) : undefined,
      trailingLimit: trailingLimit ? unmask(trailingLimit) : undefined,
      relations,
      columns,
      columnAliases,
      subqueryAliases,
      hasInvalidBranchOrderingOrLimit: invalidBranchIndices.length > 0,
      invalidBranchIndices
    };
  }
}
