import { ParsedSqlQuery, SqlParser } from './SqlParser';
import { SqlDialectValidator, SupportedSqlDialect } from './SqlDialectValidator';
import { QuerySafetyValidator } from '../database/QuerySafetyValidator';
import { TableSchemaContext } from './SchemaContextService';

export interface RepairResult {
  wasRepaired: boolean;
  repairedSql: string;
  originalSql: string;
  repairDetails?: string;
  appliedRepairs: string[];
}

export class SqlRepairEngine {
  /**
   * Deterministically repairs SQL query for dialect and structural compound query compliance
   */
  public static repair(
    sql: string,
    dialectName: string,
    options: {
      compoundIsolationMode?: 'subquery' | 'cte';
      knownTables?: TableSchemaContext[];
    } = {}
  ): RepairResult {
    const dialect = SqlDialectValidator.normalizeDialect(dialectName);
    const appliedRepairs: string[] = [];
    let currentSql = sql.trim();

    // 0. Safety verification before any repair: Reject immediately if destructive
    const preSafety = QuerySafetyValidator.validate(currentSql);
    if (!preSafety.isValid) {
      return {
        wasRepaired: false,
        repairedSql: currentSql,
        originalSql: sql,
        appliedRepairs: ['Safety rejection: Cannot repair destructive or disallowed query']
      };
    }

    // 1. Dialect-specific keyword / function repair before structural parsing
    const dialectCleaned = this.repairDialectSpecificKeywords(currentSql, dialect);
    if (dialectCleaned.sql !== currentSql) {
      appliedRepairs.push(...dialectCleaned.repairs);
      currentSql = dialectCleaned.sql;
    }

    // 2. Parse query structure
    const parsed = SqlParser.parse(currentSql, options.knownTables || []);

    // 3. Compound query branch repair (ORDER BY / LIMIT before UNION / UNION ALL / INTERSECT / EXCEPT)
    if (parsed.branches.length > 1 && parsed.hasInvalidBranchOrderingOrLimit) {
      const mode = options.compoundIsolationMode || 'subquery';
      const compoundFixed = this.repairCompoundQuery(parsed, dialect, mode);
      if (compoundFixed.sql !== currentSql) {
        appliedRepairs.push(...compoundFixed.repairs);
        currentSql = compoundFixed.sql;
      }
    }

    // 4. Dialect-specific post-structural repair (e.g. MySQL derived table aliases, Oracle AS keyword)
    const postCleaned = this.repairDialectStructuralRequirements(currentSql, dialect);
    if (postCleaned.sql !== currentSql) {
      appliedRepairs.push(...postCleaned.repairs);
      currentSql = postCleaned.sql;
    }

    // 5. Final Safety verification: Safety guard MUST NOT be bypassed by repair logic
    const postSafety = QuerySafetyValidator.validate(currentSql);
    if (!postSafety.isValid) {
      return {
        wasRepaired: false,
        repairedSql: sql,
        originalSql: sql,
        repairDetails: `Repair produced an unsafe query: ${postSafety.error}. Reverted to original.`,
        appliedRepairs: []
      };
    }

    const wasRepaired = appliedRepairs.length > 0;
    const repairDetails = wasRepaired ? appliedRepairs.join('; ') : undefined;

    return {
      wasRepaired,
      repairedSql: currentSql,
      originalSql: sql,
      repairDetails,
      appliedRepairs
    };
  }

  /**
   * Repairs compound query branches containing ORDER BY or LIMIT before UNION / UNION ALL / INTERSECT / EXCEPT
   */
  public static repairCompoundQuery(
    parsed: ParsedSqlQuery,
    dialect: SupportedSqlDialect,
    mode: 'subquery' | 'cte' = 'subquery'
  ): { sql: string; repairs: string[] } {
    const repairs: string[] = [];
    const withClause = parsed.withClause;
    const existingCtes = [...parsed.ctes];

    if (mode === 'cte') {
      // Strategy B: Isolate branch inside a dedicated CTE
      const newCtes: string[] = [];
      const newBranches: string[] = [];

      for (let idx = 0; idx < parsed.branches.length; idx++) {
        const branch = parsed.branches[idx];
        const isTargetBranch = parsed.invalidBranchIndices.includes(idx);

        if (isTargetBranch) {
          const cteName = `isolated_branch_${idx + 1}`;
          newCtes.push(`  ${cteName} AS (\n    ${branch.sql}\n  )`);
          newBranches.push(`SELECT * FROM ${cteName}`);
          repairs.push(`Extracted branch ${idx + 1} with ORDER BY/LIMIT into CTE '${cteName}'`);
        } else {
          newBranches.push(branch.sql);
        }
      }

      // Reconstruct query
      let allCtesSql = '';
      if (existingCtes.length > 0) {
        // Strip trailing WITH
        const existingCteText = existingCtes.map(c => `  ${c.name} AS (\n    ${c.body}\n  )`).join(',\n');
        allCtesSql = `WITH\n${existingCteText},\n${newCtes.join(',\n')}\n`;
      } else {
        allCtesSql = `WITH\n${newCtes.join(',\n')}\n`;
      }

      // Join branches with original compound operators
      let mainBody = '';
      for (let idx = 0; idx < newBranches.length; idx++) {
        mainBody += newBranches[idx];
        if (idx < parsed.compoundOperators.length) {
          mainBody += `\n${parsed.compoundOperators[idx]}\n`;
        }
      }

      return {
        sql: `${allCtesSql}${mainBody}`.trim(),
        repairs
      };
    }

    // Strategy A (Default): Isolate branch inside a subquery: SELECT * FROM ( <branch> ) AS branch_<idx>
    const newBranches: string[] = [];

    for (let idx = 0; idx < parsed.branches.length; idx++) {
      const branch = parsed.branches[idx];
      const isTargetBranch = parsed.invalidBranchIndices.includes(idx);

      if (isTargetBranch && !branch.isSubqueryWrapped && !branch.isParenthesized) {
        const alias = `branch_${idx + 1}`;
        // Oracle does not accept AS keyword for table aliases
        const aliasClause = dialect === 'oracle' ? ` ${alias}` : ` AS ${alias}`;
        newBranches.push(`SELECT * FROM (\n  ${branch.sql}\n)${aliasClause}`);
        repairs.push(
          `Isolated branch ${idx + 1} (${branch.hasOrderBy ? 'ORDER BY' : ''}${branch.hasOrderBy && branch.hasLimit ? ' + ' : ''}${branch.hasLimit ? 'LIMIT' : ''}) in subquery ${alias} before ${branch.operatorAfter || 'compound operator'}`
        );
      } else {
        newBranches.push(branch.sql);
      }
    }

    // Reconstruct with-clause and compound body
    let reconstructed = '';
    if (withClause) {
      reconstructed += `${withClause}\n`;
    }

    for (let idx = 0; idx < newBranches.length; idx++) {
      reconstructed += newBranches[idx];
      if (idx < parsed.compoundOperators.length) {
        reconstructed += `\n${parsed.compoundOperators[idx]}\n`;
      }
    }

    return {
      sql: reconstructed.trim(),
      repairs
    };
  }

  /**
   * Repairs dialect-specific keywords (LIMIT, TOP, ILIKE, date_trunc, etc.)
   */
  private static repairDialectSpecificKeywords(
    sql: string,
    dialect: SupportedSqlDialect
  ): { sql: string; repairs: string[] } {
    let result = sql;
    const repairs: string[] = [];

    if (dialect === 'sqlite') {
      // 1. Convert TOP n to LIMIT n in SQLite
      // e.g. SELECT TOP 10 ... -> SELECT ... LIMIT 10
      const topMatch = result.match(/^(\s*select\s+(?:distinct\s+)?)top\s+(\d+)\s+([\s\S]+)$/i);
      if (topMatch && !/\blimit\b/i.test(result)) {
        const selectPart = topMatch[1];
        const topNum = topMatch[2];
        const restOfQuery = topMatch[3];
        result = `${selectPart}${restOfQuery}\nLIMIT ${topNum}`;
        repairs.push(`Converted SQL Server TOP ${topNum} to SQLite LIMIT ${topNum}`);
      }

      // 2. Convert ILIKE to LIKE in SQLite
      if (/\bilike\b/i.test(result)) {
        result = result.replace(/\b([a-zA-Z0-9_".]+)\s+ilike\s+/gi, '$1 LIKE ');
        repairs.push(`Replaced ILIKE operator with SQLite-compatible LIKE`);
      }
    } else if (dialect === 'sqlserver') {
      // 1. Convert LIMIT n to TOP n in SQL Server (do NOT use LIMIT in SQL Server)
      // e.g. SELECT col FROM table ORDER BY col LIMIT 10 -> SELECT TOP 10 col FROM table ORDER BY col
      const limitMatch = result.match(/^(WITH[\s\S]+?\)\s*)?select\s+(distinct\s+)?([\s\S]+?)\s+limit\s+(\d+)\s*;?$/i);
      if (limitMatch) {
        const withPrefix = limitMatch[1] || '';
        const distinctPart = limitMatch[2] ? 'DISTINCT ' : '';
        const selectBody = limitMatch[3];
        const limitNum = limitMatch[4];
        result = `${withPrefix}SELECT ${distinctPart}TOP ${limitNum} ${selectBody};`.trim();
        repairs.push(`Converted LIMIT ${limitNum} to SQL Server TOP ${limitNum}`);
      }

      // 2. In SQL Server, OFFSET ... FETCH requires an ORDER BY clause
      if (/\boffset\s+\d+\s+rows\b/i.test(result) && !/\border\s+by\b/i.test(result)) {
        result = result.replace(/\b(offset\s+\d+\s+rows\b)/i, 'ORDER BY (SELECT NULL) $1');
        repairs.push(`Added deterministic ORDER BY (SELECT NULL) for SQL Server OFFSET/FETCH`);
      }
    } else if (dialect === 'oracle') {
      // 1. Convert LIMIT n to FETCH FIRST n ROWS ONLY in Oracle
      const limitMatch = result.match(/\blimit\s+(\d+)\b/i);
      if (limitMatch) {
        const limitNum = limitMatch[1];
        result = result.replace(/\blimit\s+\d+\b/gi, `FETCH FIRST ${limitNum} ROWS ONLY`);
        repairs.push(`Converted LIMIT ${limitNum} to Oracle FETCH FIRST ${limitNum} ROWS ONLY`);
      }
    } else if (dialect === 'postgresql') {
      // Convert TOP n to LIMIT n in PostgreSQL
      const topMatch = result.match(/^(\s*select\s+(?:distinct\s+)?)top\s+(\d+)\s+([\s\S]+)$/i);
      if (topMatch && !/\blimit\b/i.test(result)) {
        const selectPart = topMatch[1];
        const topNum = topMatch[2];
        const restOfQuery = topMatch[3];
        result = `${selectPart}${restOfQuery}\nLIMIT ${topNum}`;
        repairs.push(`Converted TOP ${topNum} to PostgreSQL LIMIT ${topNum}`);
      }
    } else if (dialect === 'mysql') {
      // Convert TOP n to LIMIT n in MySQL
      const topMatch = result.match(/^(\s*select\s+(?:distinct\s+)?)top\s+(\d+)\s+([\s\S]+)$/i);
      if (topMatch && !/\blimit\b/i.test(result)) {
        const selectPart = topMatch[1];
        const topNum = topMatch[2];
        const restOfQuery = topMatch[3];
        result = `${selectPart}${restOfQuery}\nLIMIT ${topNum}`;
        repairs.push(`Converted TOP ${topNum} to MySQL LIMIT ${topNum}`);
      }
    }

    return { sql: result, repairs };
  }

  /**
   * Repairs post-structural dialect requirements (derived table aliases, Oracle AS keyword)
   */
  private static repairDialectStructuralRequirements(
    sql: string,
    dialect: SupportedSqlDialect
  ): { sql: string; repairs: string[] } {
    let result = sql;
    const repairs: string[] = [];

    if (dialect === 'oracle') {
      // Oracle does not accept AS keyword for table aliases in FROM/JOIN: FROM table AS alias -> FROM table alias
      const asAliasRegex = /\b(from|join)\s+([a-zA-Z0-9_".]+|\([^)]+\))\s+as\s+([a-zA-Z0-9_"]+)/gi;
      if (asAliasRegex.test(result)) {
        result = result.replace(asAliasRegex, '$1 $2 $3');
        repairs.push(`Removed unsupported AS keyword from Oracle table alias`);
      }
    } else if (dialect === 'mysql') {
      // MySQL requires aliases for derived tables: FROM (SELECT ...) [WHERE|GROUP|ORDER...]
      let counter = 1;
      result = result.replace(/\bfrom\s*\(\s*(select[\s\S]+?)\)\s*(where|group|having|order|limit|union|;|$)/gi, (m, subq, follow) => {
        const alias = `derived_tbl_${counter++}`;
        repairs.push(`Added required alias '${alias}' to MySQL derived table`);
        return `FROM (${subq}) AS ${alias} ${follow}`;
      });
    }

    return { sql: result, repairs };
  }

  /**
   * Execution Feedback Repair:
   * Diagnoses runtime execution error from the database and performs targeted repair
   */
  public static repairExecutionError(
    failedSql: string,
    errorMessage: string,
    dialectName: string,
    knownTables: TableSchemaContext[] = []
  ): RepairResult {
    const dialect = SqlDialectValidator.normalizeDialect(dialectName);
    const errLower = (errorMessage || '').toLowerCase();
    const appliedRepairs: string[] = [];

    // Pre-safety check
    const safety = QuerySafetyValidator.validate(failedSql);
    if (!safety.isValid) {
      return {
        wasRepaired: false,
        repairedSql: failedSql,
        originalSql: failedSql,
        repairDetails: `Security check: ${safety.error}`,
        appliedRepairs: []
      };
    }

    let candidateSql = failedSql.trim();

    // Condition 1: SQLite ORDER BY or LIMIT before UNION / UNION ALL
    // Error: "ORDER BY clause should come after UNION ALL not before" or "LIMIT clause should come after..."
    if (
      errLower.includes('order by clause should come after union') ||
      errLower.includes('limit clause should come after union') ||
      (errLower.includes('syntax error') && candidateSql.toUpperCase().includes('UNION'))
    ) {
      const parsed = SqlParser.parse(candidateSql, knownTables);
      if (parsed.branches.length > 1) {
        const repaired = this.repairCompoundQuery(parsed, dialect, 'subquery');
        candidateSql = repaired.sql;
        appliedRepairs.push(...repaired.repairs);
      }
    }

    // Condition 2: SQL Server syntax error near 'LIMIT'
    else if (errLower.includes('syntax error near') && errLower.includes('limit') && dialect === 'sqlserver') {
      const repaired = this.repairDialectSpecificKeywords(candidateSql, 'sqlserver');
      candidateSql = repaired.sql;
      appliedRepairs.push(...repaired.repairs);
    }

    // Condition 3: SQLite or Postgres TOP keyword error
    else if (errLower.includes('syntax error') && /\btop\s+\d+\b/i.test(candidateSql) && (dialect === 'sqlite' || dialect === 'postgresql')) {
      const repaired = this.repairDialectSpecificKeywords(candidateSql, dialect);
      candidateSql = repaired.sql;
      appliedRepairs.push(...repaired.repairs);
    }

    // Condition 4: General fallback run through deterministic repair pipeline
    if (appliedRepairs.length === 0) {
      const generalRepair = this.repair(candidateSql, dialect, { knownTables });
      if (generalRepair.wasRepaired) {
        candidateSql = generalRepair.repairedSql;
        appliedRepairs.push(...generalRepair.appliedRepairs);
      }
    }

    // Revalidate post-repair safety
    const finalSafety = QuerySafetyValidator.validate(candidateSql);
    if (!finalSafety.isValid) {
      return {
        wasRepaired: false,
        repairedSql: failedSql,
        originalSql: failedSql,
        repairDetails: `Repaired query failed safety check: ${finalSafety.error}`,
        appliedRepairs: []
      };
    }

    return {
      wasRepaired: appliedRepairs.length > 0 && candidateSql !== failedSql,
      repairedSql: candidateSql,
      originalSql: failedSql,
      repairDetails: appliedRepairs.length > 0 ? appliedRepairs.join('; ') : undefined,
      appliedRepairs
    };
  }
}
