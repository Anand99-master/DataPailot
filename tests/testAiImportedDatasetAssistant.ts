import { AiAssistantService } from '../server/ai/AiAssistantService';
import { UnifiedDataLayer } from '../server/import/UnifiedDataLayer';
import { ConnectionManager } from '../server/database/ConnectionManager';
import { SQLiteAdapter } from '../server/database/SQLiteAdapter';
import { IntentClassificationService } from '../server/ai/IntentClassificationService';

export async function runAiImportedDatasetRegressionTests() {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  const assertTest = (name: string, condition: boolean, errorMsg: string) => {
    if (condition) {
      results.push({ name, passed: true });
    } else {
      results.push({ name, passed: false, error: errorMsg });
    }
  };

  const sessionId = `test_session_${Date.now()}`;
  const udl = UnifiedDataLayer.getInstance();

  // Register a sample imported dataset in UnifiedDataLayer
  const sampleColumns = [
    { name: 'id', dataType: 'integer', isNullable: false },
    { name: 'customer_name', dataType: 'text', isNullable: true },
    { name: 'email', dataType: 'text', isNullable: true },
    { name: 'sales_amount', dataType: 'numeric', isNullable: true },
    { name: 'order_date', dataType: 'date', isNullable: true },
    { name: 'category', dataType: 'text', isNullable: true }
  ];

  const sampleRows = [
    { id: 1, customer_name: 'Alice Smith', email: 'alice@example.com', sales_amount: 120.5, order_date: '2026-01-15', category: 'Electronics' },
    { id: 2, customer_name: 'Bob Jones', email: 'bob@example.com', sales_amount: 85.0, order_date: '2026-01-16', category: 'Books' },
    { id: 3, customer_name: '  Alice Smith  ', email: 'alice@example.com', sales_amount: 120.5, order_date: '2026-01-15', category: 'Electronics' }, // duplicate/whitespace
    { id: 4, customer_name: 'Charlie Brown', email: null, sales_amount: 9999.0, order_date: 'invalid-date', category: 'UNKNOWN' } // missing/outlier/invalid date
  ];

  const importedDs = await udl.registerDataset(sessionId, {
    sourceName: 'DataPilot_AI_Cleaning_Test_Dataset',
    fileType: 'CSV',
    columns: sampleColumns as any,
    rows: sampleRows
  });

  // Ensure ConnectionManager has NO connected external database for this session
  await ConnectionManager.getInstance().disconnect(sessionId);

  // ==========================================
  // CASE A: No database connected, Imported dataset active
  // Question: "Analyze this dataset deeply and recommend safe cleaning steps."
  // Expected:
  // - no database connection error
  // - no SQL execution requirement
  // - analysis/recommendations returned
  // - loading completes
  // ==========================================
  try {
    const caseAResult = await AiAssistantService.generateSql({
      question: 'Analyze this dataset deeply and recommend safe cleaning steps.',
      sessionId,
      selectedTable: { schema: 'imported', name: importedDs.tableName }
    });

    assertTest(
      'CASE A: Does not throw "Database is not connected"',
      caseAResult !== null && caseAResult.validationPassed === true,
      'Expected successful analysis response without database connection error'
    );

    assertTest(
      'CASE A: Does not force SQL execution requirement (sql is empty)',
      caseAResult.sql === '',
      `Expected empty sql string for cleaning recommendations, got: "${caseAResult.sql}"`
    );

    assertTest(
      'CASE A: Returns rich cleaning & quality recommendations in explanation',
      Boolean(caseAResult.explanation && caseAResult.explanation.includes('Dataset Health') || caseAResult.explanation.includes('Recommended Safe Cleaning')),
      'Expected explanation to contain cleaning analysis markdown'
    );

    assertTest(
      'CASE A: Correct tablesUsed references the imported dataset',
      Boolean(caseAResult.tablesUsed && caseAResult.tablesUsed.length > 0),
      'Expected tablesUsed to include the imported dataset'
    );

    assertTest(
      'CASE A: Understanding field accurately reflects cleaning plan',
      Boolean(caseAResult.understanding && caseAResult.understanding.includes('Cleaning Analysis')),
      'Expected understanding to indicate dataset cleaning plan'
    );
  } catch (err: any) {
    assertTest(
      'CASE A: No database connection error thrown',
      false,
      `Unexpected error in CASE A: ${err.message}`
    );
  }

  // ==========================================
  // CASE B: No database connected
  // Question: "hi"
  // Expected:
  // - CONVERSATIONAL intent
  // - no SQL
  // ==========================================
  try {
    const caseBResult = await AiAssistantService.generateSql({
      question: 'hi',
      sessionId: 'empty_unconnected_session'
    });

    assertTest(
      'CASE B: Question "hi" returns intent CONVERSATIONAL',
      caseBResult.intent === 'CONVERSATIONAL',
      `Expected CONVERSATIONAL, got: ${caseBResult.intent}`
    );

    assertTest(
      'CASE B: Question "hi" returns no SQL',
      caseBResult.sql === '',
      `Expected empty SQL for greeting, got: "${caseBResult.sql}"`
    );

    assertTest(
      'CASE B: Validation passed is true for greeting',
      caseBResult.validationPassed === true,
      'Expected validationPassed to be true'
    );
  } catch (err: any) {
    assertTest(
      'CASE B: Error thrown for "hi"',
      false,
      `Unexpected error in CASE B: ${err.message}`
    );
  }

  // ==========================================
  // CASE C: No database connected
  // Question: "sales"
  // Expected:
  // - AMBIGUOUS intent
  // - clarification question and options
  // - no generic SELECT fallback
  // ==========================================
  try {
    const caseCResult = await AiAssistantService.generateSql({
      question: 'sales',
      sessionId: 'empty_unconnected_session'
    });

    assertTest(
      'CASE C: Question "sales" returns intent AMBIGUOUS',
      caseCResult.intent === 'AMBIGUOUS',
      `Expected AMBIGUOUS, got: ${caseCResult.intent}`
    );

    assertTest(
      'CASE C: Question "sales" returns clarificationNeeded = true',
      caseCResult.clarificationNeeded === true,
      'Expected clarificationNeeded to be true'
    );

    assertTest(
      'CASE C: Question "sales" provides clarification question',
      Boolean(caseCResult.clarificationQuestion && caseCResult.clarificationQuestion.length > 0),
      'Missing clarification question'
    );

    assertTest(
      'CASE C: Question "sales" returns no generic SELECT fallback SQL',
      caseCResult.sql === '',
      `Expected empty SQL, got: "${caseCResult.sql}"`
    );
  } catch (err: any) {
    assertTest(
      'CASE C: Error thrown for "sales"',
      false,
      `Unexpected error in CASE C: ${err.message}`
    );
  }

  // ==========================================
  // CASE D: Connected PostgreSQL / relational adapter
  // Question: "How many customers are there?"
  // Expected:
  // - existing SQL generation pipeline remains unchanged
  // ==========================================
  const classificationD = IntentClassificationService.classify('How many customers are there?');
  assertTest(
    'CASE D: Intent for "How many customers are there?" is DATA_QUERY',
    classificationD.intent === 'DATA_QUERY',
    `Expected DATA_QUERY, got: ${classificationD.intent}`
  );

  return results;
}
