import { AiResponseParser } from '../server/ai/AiResponseParser';
import { AiAssistantService } from '../server/ai/AiAssistantService';
import { UnifiedDataLayer } from '../server/import/UnifiedDataLayer';
import { ImportedDataset } from '../src/types/import';

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  skipped?: boolean;
}

export async function runAiResponseParserRegressionTests(): Promise<TestResult[]> {
  const results: TestResult[] = [];

  function assert(name: string, condition: boolean, message?: string) {
    if (condition) {
      results.push({ name, passed: true });
    } else {
      results.push({ name, passed: false, error: message || 'Assertion failed' });
    }
  }

  // 1. VALID STRUCTURED AI RESPONSE
  try {
    const validJson = JSON.stringify({
      understanding: 'Calculate profit margin difference',
      sql: 'SELECT (MAX(profit_margin) - MIN(profit_margin)) AS margin_diff FROM products;',
      tablesUsed: ['products'],
      explanation: 'Calculates the difference between highest and lowest profit margin.',
      assumptions: ['Assumes profit_margin column exists'],
      warnings: []
    });

    const parsed = AiResponseParser.parseSqlResponse(validJson, { question: 'Profit margin difference' });
    assert(
      'JSON-1: Valid structured AI response parsed accurately',
      parsed.success === true &&
        parsed.repaired === false &&
        parsed.fallbackUsed === false &&
        parsed.sqlPreserved === true &&
        parsed.data.sql === 'SELECT (MAX(profit_margin) - MIN(profit_margin)) AS margin_diff FROM products;' &&
        parsed.data.tablesUsed.includes('products') &&
        parsed.data.validationPassed === true
    );
  } catch (err: any) {
    assert('JSON-1: Valid structured AI response parsed accurately', false, err.message);
  }

  // 2. MISSING COMMA (Exact position 296 regression scenario)
  try {
    // Malformed JSON where comma is missing between properties
    const missingCommaJson = `{
  "understanding": "Profit margin difference (highest minus lowest)",
  "sql": "SELECT (MAX(profit_margin) - MIN(profit_margin)) AS margin_diff FROM products;"
  "explanation": "Calculates highest minus lowest profit margin across all catalog items.",
  "tablesUsed": ["products"]
}`;

    const parsed = AiResponseParser.parseSqlResponse(missingCommaJson, { question: 'Profit margin difference' });
    assert(
      'JSON-2: Missing comma between properties deterministically repaired',
      parsed.success === true &&
        parsed.repaired === true &&
        parsed.data.sql === 'SELECT (MAX(profit_margin) - MIN(profit_margin)) AS margin_diff FROM products;' &&
        parsed.data.explanation.includes('highest minus lowest') &&
        parsed.data.tablesUsed.includes('products')
    );
  } catch (err: any) {
    assert('JSON-2: Missing comma between properties deterministically repaired', false, err.message);
  }

  // 3. MISSING CLOSING BRACE (Truncated JSON response)
  try {
    const missingClosingBraceJson = `{
  "understanding": "Calculate total revenue by region",
  "sql": "SELECT region, SUM(amount) AS total_revenue FROM orders GROUP BY region;",
  "tablesUsed": ["orders"],
  "explanation": "Groups orders by region and computes aggregate revenue."`;

    const parsed = AiResponseParser.parseSqlResponse(missingClosingBraceJson, { question: 'Revenue by region' });
    assert(
      'JSON-3: Missing closing brace closed and parsed successfully',
      parsed.success === true &&
        parsed.repaired === true &&
        parsed.data.sql.includes('SELECT region, SUM(amount)') &&
        parsed.data.tablesUsed.includes('orders')
    );
  } catch (err: any) {
    assert('JSON-3: Missing closing brace closed and parsed successfully', false, err.message);
  }

  // 4. MALFORMED QUOTED STRING (Unescaped inner quotes in explanation)
  try {
    const malformedQuotesJson = `{
  "understanding": "Product margin analysis",
  "sql": "SELECT id, name FROM products WHERE category = 'Electronics';",
  "explanation": "Finds all items in 'Electronics' category and inspects profit margins."
}`;

    const parsed = AiResponseParser.parseSqlResponse(malformedQuotesJson);
    assert(
      'JSON-4: Quoted strings and apostrophes inside values parsed cleanly',
      parsed.success === true &&
        parsed.data.sql === "SELECT id, name FROM products WHERE category = 'Electronics';"
    );
  } catch (err: any) {
    assert('JSON-4: Quoted strings and apostrophes inside values parsed cleanly', false, err.message);
  }

  // 5. MARKDOWN WRAPPED JSON (Code fences around response)
  try {
    const markdownWrappedJson = `\`\`\`json
{
  "understanding": "Monthly customer signups",
  "sql": "SELECT strftime('%Y-%m', created_at) AS month, COUNT(*) AS count FROM customers GROUP BY month;",
  "tablesUsed": ["customers"],
  "explanation": "Aggregates signups by month."
}
\`\`\``;

    const parsed = AiResponseParser.parseSqlResponse(markdownWrappedJson);
    assert(
      'JSON-5: Markdown code fences stripped and JSON parsed',
      parsed.success === true &&
        parsed.repaired === true &&
        parsed.data.sql.includes('strftime') &&
        parsed.data.tablesUsed.includes('customers')
    );
  } catch (err: any) {
    assert('JSON-5: Markdown code fences stripped and JSON parsed', false, err.message);
  }

  // 6. MULTILINE JSON TEXT (Raw unescaped newlines in string literals)
  try {
    const multilineRawJson = `{
  "understanding": "Top products by quantity",
  "sql": "SELECT product_id,
       SUM(quantity) AS total_qty
FROM order_items
GROUP BY product_id
ORDER BY total_qty DESC
LIMIT 10;",
  "explanation": "Multi-line SQL query
with unescaped newline in explanation."
}`;

    const parsed = AiResponseParser.parseSqlResponse(multilineRawJson);
    assert(
      'JSON-6: Raw newlines inside string literals sanitized and parsed',
      parsed.success === true &&
        parsed.repaired === true &&
        parsed.data.sql.includes('SUM(quantity)') &&
        parsed.data.sql.includes('ORDER BY total_qty DESC')
    );
  } catch (err: any) {
    assert('JSON-6: Raw newlines inside string literals sanitized and parsed', false, err.message);
  }

  // 7. VALID SQL + MALFORMED METADATA (Corrupted metadata with valid SQL preserved)
  try {
    const validSqlBrokenMetadata = `{
  "sql": "SELECT (MAX(profit_margin) - MIN(profit_margin)) AS margin_difference FROM products;",
  "explanation": "Calculates highest minus lowest" [BROKEN UNPARSEABLE JSON GARBAGE {}{
`;

    const parsed = AiResponseParser.parseSqlResponse(validSqlBrokenMetadata, { question: 'Profit margin diff' });
    assert(
      'JSON-7: Valid SQL preserved when surrounding metadata JSON is severely malformed',
      parsed.sqlPreserved === true &&
        parsed.fallbackUsed === true &&
        parsed.data.sql === 'SELECT (MAX(profit_margin) - MIN(profit_margin)) AS margin_difference FROM products;' &&
        parsed.data.explanation === AiResponseParser.PRESERVED_SQL_USER_MESSAGE &&
        parsed.data.warnings.includes(AiResponseParser.PRESERVED_SQL_USER_MESSAGE) &&
        parsed.userMessage === AiResponseParser.PRESERVED_SQL_USER_MESSAGE
    );
  } catch (err: any) {
    assert('JSON-7: Valid SQL preserved when surrounding metadata JSON is severely malformed', false, err.message);
  }

  // 8. MALFORMED JSON + VALID SQL (Plain conversational text with embedded SQL block)
  try {
    const conversationalWithSql = `Here is the requested analytical query to calculate customer spending:

\`\`\`sql
SELECT customer_id, SUM(total_amount) AS lifetime_value
FROM orders
GROUP BY customer_id
ORDER BY lifetime_value DESC;
\`\`\`

Let me know if you would like additional filters!`;

    const parsed = AiResponseParser.parseSqlResponse(conversationalWithSql, { question: 'Customer spending' });
    assert(
      'JSON-8: Valid SQL extracted and preserved from non-JSON conversational text',
      parsed.sqlPreserved === true &&
        parsed.fallbackUsed === true &&
        parsed.data.sql.includes('SELECT customer_id, SUM(total_amount)') &&
        parsed.data.explanation === AiResponseParser.PRESERVED_SQL_USER_MESSAGE
    );
  } catch (err: any) {
    assert('JSON-8: Valid SQL extracted and preserved from non-JSON conversational text', false, err.message);
  }

  // 9. MALFORMED JSON + INVALID SQL (No SQL present, non-JSON text)
  try {
    const nonJsonNoSql = `I cannot answer this question because the selected table does not contain customer records.`;

    const parsed = AiResponseParser.parseSqlResponse(nonJsonNoSql, { question: 'Customer stats' });
    assert(
      'JSON-9: Malformed non-JSON with no SQL handled gracefully without throwing',
      parsed.success === false &&
        parsed.sqlPreserved === false &&
        parsed.fallbackUsed === true &&
        parsed.data.sql === '' &&
        parsed.data.validationPassed === false &&
        parsed.userMessage === AiResponseParser.INVALID_FORMAT_USER_MESSAGE
    );
  } catch (err: any) {
    assert('JSON-9: Malformed non-JSON with no SQL handled gracefully without throwing', false, err.message);
  }

  // 10. RETRY / FALLBACK BEHAVIOR: Empty input handling
  try {
    const emptyResponse = '';
    const parsed = AiResponseParser.parseSqlResponse(emptyResponse, { question: 'Empty test' });
    assert(
      'JSON-10: Empty AI response produces safe fallback object without crashing',
      parsed.success === false &&
        parsed.fallbackUsed === true &&
        parsed.data.sql === '' &&
        parsed.data.validationPassed === false &&
        parsed.userMessage === AiResponseParser.INVALID_FORMAT_USER_MESSAGE
    );
  } catch (err: any) {
    assert('JSON-10: Empty AI response produces safe fallback object without crashing', false, err.message);
  }

  // 11. STRICT SCHEMA VALIDATION (Arbitrary unrelated JSON rejected from silent acceptance)
  try {
    const arbitraryJson = JSON.stringify({
      randomField: 'hello',
      anotherNumber: 42
    });
    const parsed = AiResponseParser.parseSqlResponse(arbitraryJson, { question: 'Arbitrary' });
    assert(
      'JSON-11: Arbitrary unrelated JSON is rejected and routed to safe fallback',
      parsed.success === false &&
        parsed.sqlPreserved === false &&
        parsed.data.sql === '' &&
        parsed.data.validationPassed === false
    );
  } catch (err: any) {
    assert('JSON-11: Arbitrary unrelated JSON is rejected and routed to safe fallback', false, err.message);
  }

  // 12. PARSE GENERIC JSON HELPER (Used across cleaning and diagnostics)
  try {
    const genericBroken = `\`\`\`json
[
  {"column": "price", "action": "remove_outliers"}
  {"column": "email", "action": "fill_missing"}
]
\`\`\``;
    const genericRes = AiResponseParser.parseGenericJson(genericBroken, []);
    assert(
      'JSON-12: parseGenericJson safely repairs missing commas and markdown fences in array',
      genericRes.success === true &&
        Array.isArray(genericRes.data) &&
        genericRes.data.length === 2 &&
        genericRes.data[0].column === 'price'
    );
  } catch (err: any) {
    assert('JSON-12: parseGenericJson safely repairs missing commas and markdown fences in array', false, err.message);
  }

  // 13. ANALYTICAL FOLLOW-UP: "Profit margin difference (highest minus lowest)"
  try {
    const udl = UnifiedDataLayer.getInstance();
    const sessionId = `test_margin_session_${Date.now()}`;
    const sampleRows = [
      { product_id: 1, product_name: 'A', profit_margin: 0.12 },
      { product_id: 2, product_name: 'B', profit_margin: 0.45 },
      { product_id: 3, product_name: 'C', profit_margin: 0.05 },
      { product_id: 4, product_name: 'D', profit_margin: 0.33 },
      { product_id: 5, product_name: 'E', profit_margin: 0.28 }
    ];

    const dataset = await udl.registerDataset(sessionId, {
      sourceName: 'catalog_products',
      fileType: 'CSV',
      columns: [
        { name: 'product_id', dataType: 'number', isNullable: false, isPrimaryKey: true },
        { name: 'product_name', dataType: 'string', isNullable: false, isPrimaryKey: false },
        { name: 'profit_margin', dataType: 'number', isNullable: false, isPrimaryKey: false }
      ] as any,
      rows: sampleRows
    });

    // AI model returns malformed JSON with missing comma for analytical question
    const aiOutput = `{
  "understanding": "Profit margin difference (highest minus lowest)",
  "sql": "SELECT (MAX(profit_margin) - MIN(profit_margin)) AS margin_diff FROM ${dataset.tableName};"
  "explanation": "Calculates profit margin difference between highest and lowest catalog items."
}`;

    const parseResult = AiResponseParser.parseSqlResponse(aiOutput, {
      question: 'Profit margin difference (highest minus lowest)',
      defaultDialect: 'SQLite'
    });

    assert(
      'JSON-13: Analytical follow-up parsed without error and SQL preserved',
      parseResult.success === true &&
        parseResult.data.sql.includes(dataset.tableName) &&
        parseResult.data.sql.includes('profit_margin')
    );

    // 14. SQL EXECUTION INDEPENDENCE: Preserved/repaired SQL executes directly in SQLite
    const execResult = await udl.executeQuery(sessionId, parseResult.data.sql);
    assert(
      'JSON-14: Preserved SQL executes independently and accurately in SQLite',
      Array.isArray(execResult.rows) &&
        execResult.rows.length === 1 &&
        Math.abs(Number(execResult.rows[0].margin_diff) - 0.4) < 0.001
    );

    // 15. MALFORMED JSON + INVALID SQL: Rejection does not crash or expose raw SyntaxError
    const invalidQueryOutput = `{
  "sql": "SELECT FROM WHERE broken syntax 123 %&#",
  "explanation": "broken text" [corrupted non-json {}{]
`;
    const invalidParsed = AiResponseParser.parseSqlResponse(invalidQueryOutput);
    assert(
      'JSON-15: Malformed JSON with invalid SQL safely returns fallback without raw parser crash',
      invalidParsed.data.validationPassed === false &&
        invalidParsed.sqlPreserved === false &&
        !invalidParsed.userMessage?.includes('SyntaxError') &&
        invalidParsed.userMessage === AiResponseParser.INVALID_FORMAT_USER_MESSAGE
    );
  } catch (err: any) {
    assert('JSON-13/14/15: Analytical follow-up end-to-end integration', false, err.message);
  }

  return results;
}
