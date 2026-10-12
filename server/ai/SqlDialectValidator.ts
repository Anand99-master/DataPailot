import { ParsedSqlQuery, SqlParser } from './SqlParser';

export type SupportedSqlDialect = 'sqlite' | 'postgresql' | 'mysql' | 'sqlserver' | 'oracle';

export interface DialectValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  branchIndex?: number;
  fixSuggestion?: string;
}

export interface DialectValidationResult {
  isValid: boolean;
  dialect: SupportedSqlDialect;
  issues: DialectValidationIssue[];
  errors: string[];
  warnings: string[];
}

export class SqlDialectValidator {
  public static normalizeDialect(dialect: string): SupportedSqlDialect {
    const d = (dialect || '').toLowerCase();
    if (d.includes('sqlite')) return 'sqlite';
    if (d.includes('postgr') || d === 'pg') return 'postgresql';
    if (d.includes('mysql') || d.includes('mariadb')) return 'mysql';
    if (d.includes('sqlserver') || d.includes('mssql') || d.includes('tsql')) return 'sqlserver';
    if (d.includes('oracle')) return 'oracle';
    return 'sqlite'; // Default fallback safe for imported datasets
  }

  public static validate(sql: string, dialectName: string, parsed?: ParsedSqlQuery): DialectValidationResult {
    const dialect = this.normalizeDialect(dialectName);
    const parsedQuery = parsed || SqlParser.parse(sql);
    const issues: DialectValidationIssue[] = [];

    switch (dialect) {
      case 'sqlite':
        this.validateSqlite(parsedQuery, issues);
        break;
      case 'postgresql':
        this.validatePostgres(parsedQuery, issues);
        break;
      case 'mysql':
        this.validateMySql(parsedQuery, issues);
        break;
      case 'sqlserver':
        this.validateSqlServer(parsedQuery, issues);
        break;
      case 'oracle':
        this.validateOracle(parsedQuery, issues);
        break;
    }

    const errors = issues.filter(i => i.severity === 'error').map(i => i.message);
    const warnings = issues.filter(i => i.severity === 'warning').map(i => i.message);

    return {
      isValid: errors.length === 0,
      dialect,
      issues,
      errors,
      warnings
    };
  }

  private static validateSqlite(query: ParsedSqlQuery, issues: DialectValidationIssue[]) {
    // 1. Compound query branches: SQLite rejects ORDER BY or LIMIT before UNION / UNION ALL / INTERSECT / EXCEPT
    if (query.branches.length > 1) {
      for (let idx = 0; idx < query.branches.length - 1; idx++) {
        const b = query.branches[idx];
        if (!b.isParenthesized && !b.isSubqueryWrapped) {
          if (b.hasOrderBy) {
            issues.push({
              severity: 'error',
              code: 'SQLITE_ORDER_BY_BEFORE_UNION',
              message: `ORDER BY clause should come after ${b.operatorAfter || 'UNION ALL'} not before`,
              branchIndex: idx,
              fixSuggestion: `Isolate branch ${idx + 1} inside a subquery or separate CTE`
            });
          }
          if (b.hasLimit) {
            issues.push({
              severity: 'error',
              code: 'SQLITE_LIMIT_BEFORE_UNION',
              message: `LIMIT clause should come after ${b.operatorAfter || 'UNION ALL'} not before`,
              branchIndex: idx,
              fixSuggestion: `Isolate branch ${idx + 1} inside a subquery or separate CTE`
            });
          }
        }
      }

      // If branch 0 needed branch-level LIMIT and last branch also has LIMIT, check last branch
      if (query.branches.length > 1) {
        const firstHasLimit = query.branches[0].hasLimit;
        const last = query.branches[query.branches.length - 1];
        if (firstHasLimit && last.hasLimit && !last.isParenthesized && !last.isSubqueryWrapped) {
          issues.push({
            severity: 'warning',
            code: 'SQLITE_BRANCH_LIMIT_AMBIGUITY',
            message: `Final compound branch limit may be evaluated as global query limit rather than branch limit`,
            branchIndex: query.branches.length - 1,
            fixSuggestion: `Isolate final branch inside a subquery for unambiguous branch-level limit`
          });
        }
      }
    }

    // 2. Reject TOP syntax in SQLite
    const topRegex = /\bselect\s+(?:distinct\s+)?top\s+\d+\b/i;
    if (topRegex.test(query.sanitizedSql)) {
      issues.push({
        severity: 'error',
        code: 'SQLITE_TOP_NOT_SUPPORTED',
        message: `SQLite does not support TOP syntax. Use LIMIT instead.`,
        fixSuggestion: `Replace TOP n with LIMIT n at the end of the SELECT query.`
      });
    }

    // 3. Reject date_trunc in SQLite
    if (/\bdate_trunc\s*\(/i.test(query.sanitizedSql)) {
      issues.push({
        severity: 'warning',
        code: 'SQLITE_DATE_TRUNC_UNSUPPORTED',
        message: `PostgreSQL function date_trunc() is not supported in SQLite. Use strftime() instead.`,
        fixSuggestion: `Replace date_trunc('month', col) with strftime('%Y-%m', col)`
      });
    }

    // 4. Check ILIKE in SQLite
    if (/\bilike\b/i.test(query.sanitizedSql)) {
      issues.push({
        severity: 'warning',
        code: 'SQLITE_ILIKE_UNSUPPORTED',
        message: `ILIKE is not a standard SQLite operator. In SQLite, LIKE is case-insensitive for ASCII characters.`,
        fixSuggestion: `Replace ILIKE with LIKE`
      });
    }
  }

  private static validatePostgres(query: ParsedSqlQuery, issues: DialectValidationIssue[]) {
    // 1. TOP not supported in Postgres
    if (/\bselect\s+(?:distinct\s+)?top\s+\d+\b/i.test(query.sanitizedSql)) {
      issues.push({
        severity: 'error',
        code: 'PG_TOP_NOT_SUPPORTED',
        message: `PostgreSQL does not support TOP syntax. Use LIMIT instead.`,
        fixSuggestion: `Use LIMIT instead of TOP.`
      });
    }

    // 2. Compound branches with branch ORDER BY require parentheses in PostgreSQL
    if (query.branches.length > 1) {
      for (let idx = 0; idx < query.branches.length - 1; idx++) {
        const b = query.branches[idx];
        if (b.hasOrderBy && !b.isParenthesized && !b.isSubqueryWrapped) {
          issues.push({
            severity: 'error',
            code: 'PG_UNPARENTHESIZED_BRANCH_ORDER_BY',
            message: `In PostgreSQL, compound query branches with ORDER BY must be enclosed in parentheses or subqueries.`,
            branchIndex: idx,
            fixSuggestion: `Enclose branch query in parentheses: (SELECT ... ORDER BY ... LIMIT ...)`
          });
        }
      }
    }
  }

  private static validateMySql(query: ParsedSqlQuery, issues: DialectValidationIssue[]) {
    // 1. TOP not supported in MySQL
    if (/\bselect\s+(?:distinct\s+)?top\s+\d+\b/i.test(query.sanitizedSql)) {
      issues.push({
        severity: 'error',
        code: 'MYSQL_TOP_NOT_SUPPORTED',
        message: `MySQL does not support TOP syntax. Use LIMIT instead.`,
        fixSuggestion: `Use LIMIT instead of TOP.`
      });
    }

    // 2. Compound branches with ORDER BY before UNION
    if (query.branches.length > 1) {
      for (let idx = 0; idx < query.branches.length - 1; idx++) {
        const b = query.branches[idx];
        if (b.hasOrderBy && !b.isParenthesized && !b.isSubqueryWrapped) {
          issues.push({
            severity: 'error',
            code: 'MYSQL_BRANCH_ORDER_BY_WITHOUT_PARENS',
            message: `In MySQL, ORDER BY in earlier UNION branches must be enclosed in parentheses or a subquery.`,
            branchIndex: idx,
            fixSuggestion: `Enclose branch in parentheses or subquery: (SELECT ... ORDER BY ... LIMIT ...)`
          });
        }
      }
    }

    // 3. Check for unaliased derived tables: FROM (SELECT ...) without alias
    if (/\bfrom\s*\(\s*select\b[\s\S]+?\)\s*(?:where|group|having|order|limit|union|;|$)/i.test(query.sanitizedSql)) {
      issues.push({
        severity: 'warning',
        code: 'MYSQL_DERIVED_TABLE_REQUIRES_ALIAS',
        message: `Every derived table in MySQL must have its own alias in the FROM clause.`,
        fixSuggestion: `Add AS derived_alias to the subquery in the FROM clause.`
      });
    }
  }

  private static validateSqlServer(query: ParsedSqlQuery, issues: DialectValidationIssue[]) {
    // 1. LIMIT is NOT supported in SQL Server
    if (/\blimit\s+\d+\b/i.test(query.sanitizedSql)) {
      issues.push({
        severity: 'error',
        code: 'SQLSERVER_LIMIT_NOT_SUPPORTED',
        message: `SQL Server does not support the LIMIT clause. Use TOP or OFFSET ... FETCH instead.`,
        fixSuggestion: `Use SELECT TOP n or OFFSET m ROWS FETCH NEXT n ROWS ONLY`
      });
    }

    // 2. In SQL Server, OFFSET ... FETCH REQUIRES an ORDER BY clause
    if (/\boffset\s+\d+\s+rows\b/i.test(query.sanitizedSql) && !/\border\s+by\b/i.test(query.sanitizedSql)) {
      issues.push({
        severity: 'error',
        code: 'SQLSERVER_OFFSET_REQUIRES_ORDER_BY',
        message: `In SQL Server, OFFSET and FETCH clauses mandate an ORDER BY clause.`,
        fixSuggestion: `Add an ORDER BY clause before OFFSET`
      });
    }
  }

  private static validateOracle(query: ParsedSqlQuery, issues: DialectValidationIssue[]) {
    // 1. LIMIT is NOT supported in Oracle
    if (/\blimit\s+\d+\b/i.test(query.sanitizedSql)) {
      issues.push({
        severity: 'error',
        code: 'ORACLE_LIMIT_NOT_SUPPORTED',
        message: `Oracle does not support the LIMIT clause. Use FETCH FIRST n ROWS ONLY instead.`,
        fixSuggestion: `Use FETCH FIRST n ROWS ONLY`
      });
    }

    // 2. Table aliases in Oracle FROM clause do NOT accept AS keyword: FROM table_name AS alias -> FROM table_name alias
    if (/\bfrom\s+[a-zA-Z0-9_"]+\s+as\s+[a-zA-Z0-9_"]+/i.test(query.sanitizedSql)) {
      issues.push({
        severity: 'warning',
        code: 'ORACLE_TABLE_ALIAS_AS_KEYWORD',
        message: `Oracle does not support the AS keyword for table aliases in the FROM clause.`,
        fixSuggestion: `Remove AS keyword from table alias`
      });
    }
  }
}
