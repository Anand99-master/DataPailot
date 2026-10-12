import { DatabaseSync } from 'node:sqlite';
import { SqlParser } from '../server/ai/SqlParser';
import { SqlDialectValidator } from '../server/ai/SqlDialectValidator';
import { SqlRepairEngine } from '../server/ai/SqlRepairEngine';
import { SchemaValidator } from '../server/ai/SchemaValidator';
import { SqlValidationPipeline } from '../server/ai/SqlValidationPipeline';
import { QuerySafetyValidator } from '../server/database/QuerySafetyValidator';
import { TableSchemaContext } from '../server/ai/SchemaContextService';
import { UnifiedDataLayer } from '../server/import/UnifiedDataLayer';

export async function runSqlValidationAndRepairPipelineTests() {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  const assertTest = (name: string, condition: boolean, errorMsg: string) => {
    if (condition) {
      results.push({ name, passed: true });
    } else {
      results.push({ name, passed: false, error: errorMsg });
    }
  };

  console.log('\n--- 65. SQL VALIDATION & REPAIR PIPELINE REGRESSION MATRIX ---');

  // Shared test schema
  const knownTables: TableSchemaContext[] = [
    {
      tableName: 'imported_ecom',
      schemaName: 'public',
      columns: [
        { name: 'order_id', dataType: 'text', isNullable: false },
        { name: 'category', dataType: 'text', isNullable: true },
        { name: 'sales', dataType: 'numeric', isNullable: true },
        { name: 'profit', dataType: 'numeric', isNullable: true }
      ]
    },
    {
      tableName: 'orders',
      schemaName: 'public',
      columns: [
        { name: 'id', dataType: 'integer', isNullable: false },
        { name: 'amount', dataType: 'numeric', isNullable: true },
        { name: 'status', dataType: 'text', isNullable: true }
      ]
    },
    {
      tableName: 'v_monthly_summary',
      schemaName: 'public',
      table_type: 'VIEW',
      columns: [
        { name: 'month', dataType: 'text', isNullable: false },
        { name: 'total_amount', dataType: 'numeric', isNullable: false }
      ]
    } as any
  ];

  // =========================================================================
  // Test 1: CTE + UNION ALL (Standard valid compound query with CTE)
  // =========================================================================
  const test1Sql = `
    WITH category_summary AS (
      SELECT category, SUM(sales) AS total_sales
      FROM imported_ecom
      GROUP BY category
    )
    SELECT category, total_sales, 'High' AS tier
    FROM category_summary
    WHERE total_sales > 5000
    UNION ALL
    SELECT category, total_sales, 'Standard' AS tier
    FROM category_summary
    WHERE total_sales <= 5000
  `;

  const parsed1 = SqlParser.parse(test1Sql, knownTables);
  assertTest('1.1 SqlParser correctly extracts CTE "category_summary"', parsed1.ctes.length === 1 && parsed1.ctes[0].name === 'category_summary', 'Failed to extract CTE');
  assertTest('1.2 SqlParser detects UNION ALL compound operator', parsed1.compoundOperators.includes('UNION ALL'), 'Failed to detect UNION ALL');
  assertTest('1.3 SqlParser splits into 2 branches', parsed1.branches.length === 2, 'Failed to split branches');
  assertTest('1.4 No invalid branch ordering on standard CTE+UNION ALL', !parsed1.hasInvalidBranchOrderingOrLimit, 'Falsely flagged invalid branch');

  const val1 = SchemaValidator.validate(test1Sql, knownTables);
  assertTest('1.5 SchemaValidator does NOT report CTE as missing table', val1.isValid && !val1.invalidTables.includes('category_summary'), 'Reported CTE as invalid table');

  // =========================================================================
  // Test 2: CTE + UNION ALL + ORDER BY (Trailing compound ORDER BY)
  // =========================================================================
  const test2Sql = `
    WITH category_summary AS (
      SELECT category, SUM(sales) AS total_sales
      FROM imported_ecom
      GROUP BY category
    )
    SELECT category, total_sales
    FROM category_summary
    WHERE total_sales > 1000
    UNION ALL
    SELECT category, total_sales
    FROM category_summary
    WHERE total_sales <= 1000
    ORDER BY total_sales DESC
  `;

  const parsed2 = SqlParser.parse(test2Sql, knownTables);
  assertTest('2.1 Trailing ORDER BY recognized on compound query', Boolean(parsed2.trailingOrderBy && parsed2.trailingOrderBy.includes('total_sales DESC')), 'Trailing ORDER BY missed');
  assertTest('2.2 Trailing ORDER BY is NOT marked as invalid branch ordering', !parsed2.hasInvalidBranchOrderingOrLimit, 'Falsely marked trailing ORDER BY as invalid branch');

  // =========================================================================
  // Test 3: Branch-level LIMIT and ORDER BY before UNION ALL (The failing bug)
  // =========================================================================
  const test3Sql = `
    WITH category_metrics AS (
      SELECT category, SUM(sales) AS total_sales
      FROM imported_ecom
      GROUP BY category
    )
    SELECT category, total_sales, 'Top Performer' AS tier
    FROM category_metrics
    WHERE total_sales > 1000
    ORDER BY total_sales DESC
    LIMIT 1
    UNION ALL
    SELECT category, total_sales, 'Other' AS tier
    FROM category_metrics
    WHERE total_sales <= 1000
  `;

  const parsed3 = SqlParser.parse(test3Sql, knownTables);
  assertTest('3.1 Detects branch 0 has ORDER BY and LIMIT before UNION ALL', parsed3.hasInvalidBranchOrderingOrLimit && parsed3.invalidBranchIndices.includes(0), 'Failed to detect invalid branch limit');

  const dialectVal3 = SqlDialectValidator.validate(test3Sql, 'sqlite', parsed3);
  assertTest('3.2 SQLite dialect rejects ORDER BY before UNION ALL', !dialectVal3.isValid && dialectVal3.errors.some(e => e.includes('ORDER BY clause should come after')), 'Dialect failed to reject ORDER BY before UNION ALL');

  const pipelineRes3 = SqlValidationPipeline.validateAndRepair(test3Sql, 'sqlite', knownTables, { autoRepair: true });
  assertTest('3.3 Pipeline automatically repairs the query', pipelineRes3.wasRepaired && pipelineRes3.isValid, 'Pipeline failed to repair query');
  assertTest('3.4 Repaired SQL isolates branch in subquery with alias', pipelineRes3.sql.includes('SELECT * FROM (') && pipelineRes3.sql.includes('AS branch_1'), 'Repaired SQL missing subquery isolation');
  assertTest('3.5 Preserves analytical intent, metrics, and filters', pipelineRes3.sql.includes('ORDER BY total_sales DESC') && pipelineRes3.sql.includes('LIMIT 1') && pipelineRes3.sql.includes("'Top Performer'"), 'Repaired SQL lost analytical intent');

  // Test execution of repaired SQL in actual SQLite databaseSync
  const testDb = new DatabaseSync(':memory:');
  testDb.exec('CREATE TABLE imported_ecom (order_id TEXT, category TEXT, sales REAL, profit REAL);');
  testDb.exec("INSERT INTO imported_ecom VALUES ('1', 'Tech', 8000, 2000), ('2', 'Furniture', 3000, 500), ('3', 'Office', 800, 100);");

  let sqliteErrorBefore = '';
  try {
    testDb.prepare(test3Sql).all();
  } catch (err: any) {
    sqliteErrorBefore = err.message;
  }
  assertTest('3.6 Original query fails on SQLite as expected', sqliteErrorBefore.includes('ORDER BY clause should come after UNION ALL not before'), `Expected SQLite error, got: ${sqliteErrorBefore}`);

  const rowsAfterRepair = testDb.prepare(pipelineRes3.sql).all() as any[];
  assertTest('3.7 Repaired query executes flawlessly in SQLite', rowsAfterRepair.length >= 2, `Execution returned ${rowsAfterRepair.length} rows`);
  assertTest('3.8 Top 1 performer branch returned accurately', rowsAfterRepair[0].category === 'Tech' && rowsAfterRepair[0].tier === 'Top Performer', 'Top performer logic preserved');

  // =========================================================================
  // Test 4: Top-1 branch using a separate CTE (CTE isolation mode)
  // =========================================================================
  const repairedCteResult = SqlRepairEngine.repair(test3Sql, 'sqlite', {
    compoundIsolationMode: 'cte',
    knownTables
  });

  assertTest('4.1 CTE mode repairs query', repairedCteResult.wasRepaired, 'CTE mode failed to repair');
  assertTest('4.2 Dedicated CTE created for branch', repairedCteResult.repairedSql.includes('isolated_branch_1 AS'), 'Missing isolated CTE');
  assertTest('4.3 Main query selects from isolated CTE', repairedCteResult.repairedSql.includes('SELECT * FROM isolated_branch_1'), 'Main query does not select from isolated CTE');

  const rowsCteRepair = testDb.prepare(repairedCteResult.repairedSql).all() as any[];
  assertTest('4.4 CTE-repaired query executes successfully in SQLite', rowsCteRepair.length >= 2 && rowsCteRepair[0].category === 'Tech', 'CTE-repaired execution failed');

  // =========================================================================
  // Test 5: Multiple chained CTEs
  // =========================================================================
  const test5Sql = `
    WITH cte_raw AS (
      SELECT category, sales FROM imported_ecom
    ),
    cte_filtered AS (
      SELECT category, sales FROM cte_raw WHERE sales > 1000
    ),
    cte_aggregated AS (
      SELECT category, SUM(sales) AS total_sales FROM cte_filtered GROUP BY category
    )
    SELECT category, total_sales FROM cte_aggregated
  `;

  const parsed5 = SqlParser.parse(test5Sql, knownTables);
  assertTest('5.1 Parses all 3 chained CTEs', parsed5.ctes.length === 3, `Expected 3 CTEs, got ${parsed5.ctes.length}`);
  assertTest('5.2 CTE names correctly extracted in chain', parsed5.ctes[0].name === 'cte_raw' && parsed5.ctes[1].name === 'cte_filtered' && parsed5.ctes[2].name === 'cte_aggregated', 'CTE names mismatch');

  const val5 = SchemaValidator.validate(test5Sql, knownTables);
  assertTest('5.3 Multiple CTEs pass schema validation with zero false positives', val5.isValid && val5.invalidTables.length === 0, 'Schema validation flagged CTEs');

  // =========================================================================
  // Test 6: CTE referencing another CTE
  // =========================================================================
  assertTest('6.1 cte_filtered references cte_raw cleanly', val5.relationDetails?.ctes.includes('cte_raw') && val5.relationDetails?.ctes.includes('cte_filtered'), 'CTE reference failed');

  // =========================================================================
  // Test 7: CTE false-positive schema warning check & relation distinguishing
  // =========================================================================
  const test7Sql = `
    WITH category_metrics AS (
      SELECT category, SUM(sales) AS total_sales
      FROM imported_ecom
      GROUP BY category
    )
    SELECT cm.category, cm.total_sales, v.total_amount
    FROM category_metrics cm
    JOIN v_monthly_summary v ON 1=1
    JOIN (SELECT id FROM orders) subq ON 1=1
  `;

  const val7 = SchemaValidator.validate(test7Sql, knownTables);
  assertTest('7.1 CTE category_metrics is recognized as CTE (no invalid table warning)', !val7.invalidTables.includes('category_metrics'), 'False positive warning on CTE');
  assertTest('7.2 Distinguishes physical table', val7.relationDetails?.physicalTables.includes('imported_ecom') && val7.relationDetails?.physicalTables.includes('orders'), 'Failed to distinguish physical table');
  assertTest('7.3 Distinguishes view', Boolean(val7.relationDetails?.views.includes('v_monthly_summary')), 'Failed to distinguish view');
  assertTest('7.4 Distinguishes CTE', Boolean(val7.relationDetails?.ctes.includes('category_metrics')), 'Failed to distinguish CTE');
  assertTest('7.5 Distinguishes subquery alias', Boolean(val7.relationDetails?.subqueries.includes('subq')), 'Failed to distinguish subquery alias');

  // =========================================================================
  // Test 8: SQLite compound query validation & repair
  // =========================================================================
  const sqliteCompoundRaw = `
    SELECT category, sales FROM imported_ecom ORDER BY sales DESC LIMIT 1
    UNION ALL
    SELECT category, sales FROM imported_ecom WHERE sales < 1000
  `;
  const sqliteRepair = SqlRepairEngine.repair(sqliteCompoundRaw, 'sqlite');
  assertTest('8.1 SQLite compound query branch ORDER BY/LIMIT repaired', sqliteRepair.wasRepaired, 'Failed to repair SQLite compound query');
  assertTest('8.2 SQLite compound query executes in SQLite', testDb.prepare(sqliteRepair.repairedSql).all().length === 2, 'Failed SQLite execution');

  // =========================================================================
  // Test 9: PostgreSQL compound queries
  // =========================================================================
  const pgCompoundRaw = `
    SELECT category, sales FROM imported_ecom ORDER BY sales DESC LIMIT 1
    UNION ALL
    SELECT category, sales FROM imported_ecom WHERE sales < 1000
  `;
  const pgVal = SqlDialectValidator.validate(pgCompoundRaw, 'postgresql');
  assertTest('9.1 PostgreSQL dialect flags unparenthesized branch ORDER BY', !pgVal.isValid, 'Postgres dialect failed to flag');

  const pgRepaired = SqlRepairEngine.repair(pgCompoundRaw, 'postgresql');
  assertTest('9.2 PostgreSQL query repaired with subquery isolation', pgRepaired.wasRepaired && pgRepaired.repairedSql.includes('SELECT * FROM ('), 'Postgres repair failed');

  // =========================================================================
  // Test 10: MySQL compound queries
  // =========================================================================
  const mysqlRaw = `
    SELECT category, sales FROM imported_ecom ORDER BY sales DESC LIMIT 1
    UNION ALL
    SELECT category, sales FROM imported_ecom WHERE sales < 1000
  `;
  const mysqlRepaired = SqlRepairEngine.repair(mysqlRaw, 'mysql');
  assertTest('10.1 MySQL compound query repaired with aliased derived table', mysqlRepaired.wasRepaired && mysqlRepaired.repairedSql.includes('AS branch_1'), 'MySQL repair failed');

  // =========================================================================
  // Test 11: SQL Server compound queries & TOP/OFFSET rules
  // =========================================================================
  const sqlServerLimitSql = `
    SELECT id, amount FROM orders LIMIT 10;
  `;
  const sqlServerVal = SqlDialectValidator.validate(sqlServerLimitSql, 'sqlserver');
  assertTest('11.1 SQL Server rejects LIMIT keyword', !sqlServerVal.isValid && sqlServerVal.errors.some(e => e.includes('LIMIT')), 'SQL Server failed to reject LIMIT');

  const sqlServerRepaired = SqlRepairEngine.repair(sqlServerLimitSql, 'sqlserver');
  assertTest('11.2 SQL Server repair converts LIMIT to TOP', sqlServerRepaired.repairedSql.includes('TOP 10'), 'Failed to convert LIMIT to TOP for SQL Server');
  assertTest('11.3 Repaired SQL Server query does NOT contain LIMIT', !sqlServerRepaired.repairedSql.includes('LIMIT'), 'LIMIT still present in SQL Server SQL');

  const sqlServerOffsetRaw = `
    SELECT id, amount FROM orders OFFSET 10 ROWS FETCH NEXT 5 ROWS ONLY;
  `;
  const sqlServerOffsetRepaired = SqlRepairEngine.repair(sqlServerOffsetRaw, 'sqlserver');
  assertTest('11.4 Injects required ORDER BY for SQL Server OFFSET/FETCH', sqlServerOffsetRepaired.repairedSql.includes('ORDER BY'), 'Missing required ORDER BY for OFFSET/FETCH');

  // =========================================================================
  // Test 12: Oracle compound queries & FETCH FIRST rules
  // =========================================================================
  const oracleLimitSql = `
    SELECT id, amount FROM orders LIMIT 5
  `;
  const oracleVal = SqlDialectValidator.validate(oracleLimitSql, 'oracle');
  assertTest('12.1 Oracle rejects LIMIT keyword', !oracleVal.isValid, 'Oracle failed to reject LIMIT');

  const oracleRepaired = SqlRepairEngine.repair(oracleLimitSql, 'oracle');
  assertTest('12.2 Oracle repair converts LIMIT to FETCH FIRST', oracleRepaired.repairedSql.includes('FETCH FIRST 5 ROWS ONLY'), 'Failed to convert to FETCH FIRST for Oracle');
  assertTest('12.3 Repaired Oracle query does NOT contain LIMIT', !oracleRepaired.repairedSql.includes('LIMIT'), 'LIMIT still present in Oracle SQL');

  const oracleAliasSql = `SELECT * FROM orders AS o;`;
  const oracleAliasRepaired = SqlRepairEngine.repair(oracleAliasSql, 'oracle');
  assertTest('12.4 Removes unsupported AS keyword from Oracle table alias', !oracleAliasRepaired.repairedSql.includes('orders AS o'), 'Failed to remove AS keyword for Oracle table alias');

  // =========================================================================
  // Test 13: Syntax error auto-repair (Execution Feedback Repair)
  // =========================================================================
  const failingSql = `
    SELECT category, sales FROM imported_ecom ORDER BY sales DESC LIMIT 1
    UNION ALL
    SELECT category, sales FROM imported_ecom
  `;
  const sqliteRuntimeError = 'ORDER BY clause should come after UNION ALL not before';

  const feedbackRepair = SqlRepairEngine.repairExecutionError(failingSql, sqliteRuntimeError, 'sqlite', knownTables);
  assertTest('13.1 Execution feedback diagnoses error and repairs query', feedbackRepair.wasRepaired, 'Execution feedback failed to repair');
  assertTest('13.2 Repaired query executes in SQLite without error', testDb.prepare(feedbackRepair.repairedSql).all().length > 0, 'Repaired SQL failed SQLite execution');

  // =========================================================================
  // Test 14: Repair followed by safety validation (Safety can NEVER be bypassed)
  // =========================================================================
  const maliciousQuery = `
    DROP TABLE imported_ecom; SELECT * FROM orders;
  `;
  const maliciousPipeline = SqlValidationPipeline.validateAndRepair(maliciousQuery, 'sqlite', knownTables, { autoRepair: true });
  assertTest('14.1 Destructive SQL is blocked by pipeline', !maliciousPipeline.isValid, 'Malicious SQL was not blocked');
  assertTest('14.2 Destructive SQL cannot be repaired into execution', !maliciousPipeline.wasRepaired, 'Malicious query was falsely repaired');

  const destructiveUpdate = `UPDATE orders SET amount = 0;`;
  const updatePipeline = SqlValidationPipeline.validateAndRepair(destructiveUpdate, 'sqlite', knownTables, { autoRepair: true });
  assertTest('14.3 UPDATE is strictly blocked', !updatePipeline.isValid, 'UPDATE was not blocked');

  // =========================================================================
  // Test 15: Exact failing business-insight query from Ecommerce dataset
  // =========================================================================
  const ecommerceFailingQuery = `
    WITH category_metrics AS (
      SELECT category, SUM(sales) AS total_sales, COUNT(*) AS order_count
      FROM imported_ecom
      GROUP BY category
    )
    SELECT category, total_sales, order_count, 'Top Category' AS performance_tier
    FROM category_metrics
    WHERE total_sales > 1000
    ORDER BY total_sales DESC
    LIMIT 1
    UNION ALL
    SELECT category, total_sales, order_count, 'Standard Category' AS performance_tier
    FROM category_metrics
    WHERE total_sales <= 1000
  `;

  // Validate with pipeline
  const ecommercePipeline = SqlValidationPipeline.validateAndRepair(ecommerceFailingQuery, 'sqlite', knownTables, { autoRepair: true });

  assertTest('15.1 No false "invalid category_metrics table" warning', !ecommercePipeline.errors.some(e => e.includes('category_metrics')), 'False invalid table warning on category_metrics');
  assertTest('15.2 Pipeline detects and repairs ORDER BY/LIMIT before UNION ALL', ecommercePipeline.wasRepaired, 'Failed to repair Ecommerce query');
  assertTest('15.3 Result is valid read-only SQL', ecommercePipeline.isValid && ecommercePipeline.safety.isValid, 'Resulting query is not valid read-only SQL');

  // Execute directly on the SQLite database Sync
  const ecommerceRows = testDb.prepare(ecommercePipeline.sql).all() as any[];
  assertTest('15.4 Successful execution on underlying data without SQLite syntax error', ecommerceRows.length === 2, `Expected 2 rows, got ${ecommerceRows.length}`);
  assertTest('15.5 Top performer row accurately produced', ecommerceRows[0].category === 'Tech' && ecommerceRows[0].performance_tier === 'Top Category', 'Top performer row mismatch');
  assertTest('15.6 Standard category row accurately produced', ecommerceRows[1].category === 'Office' && ecommerceRows[1].performance_tier === 'Standard Category', 'Standard category row mismatch');

  return results;
}

if (process.argv[1]?.includes('testSqlValidationAndRepairPipeline')) {
  runSqlValidationAndRepairPipelineTests().then(res => {
    let passed = 0;
    for (const r of res) {
      if (r.passed) {
        passed++;
        console.log(`  ✓ PASS: ${r.name}`);
      } else {
        console.error(`  ✗ FAIL: ${r.name} -> ${r.error}`);
      }
    }
    console.log(`\nResult: ${passed}/${res.length} passed.`);
    if (passed !== res.length) process.exit(1);
  });
}
