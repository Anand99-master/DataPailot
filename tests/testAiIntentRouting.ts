import { IntentClassificationService } from '../server/ai/IntentClassificationService';
import { AiAssistantService } from '../server/ai/AiAssistantService';

export async function runAiIntentRoutingTests() {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  const assertTest = (name: string, condition: boolean, errorMsg: string) => {
    if (condition) {
      results.push({ name, passed: true });
    } else {
      results.push({ name, passed: false, error: errorMsg });
    }
  };

  // 1. "hi" -> conversational, no SQL
  const hiResult = IntentClassificationService.classify('hi');
  assertTest('1. "hi" classifies as CONVERSATIONAL', hiResult.intent === 'CONVERSATIONAL', `Expected CONVERSATIONAL, got ${hiResult.intent}`);
  assertTest('1. "hi" has friendly response', Boolean(hiResult.response && hiResult.response.includes('👋')), 'Missing greeting response');

  // 2. "hello" -> conversational, no SQL
  const helloResult = IntentClassificationService.classify('hello');
  assertTest('2. "hello" classifies as CONVERSATIONAL', helloResult.intent === 'CONVERSATIONAL', `Expected CONVERSATIONAL, got ${helloResult.intent}`);

  // 3. "hii" -> conversational, no SQL
  const hiiResult = IntentClassificationService.classify('hii');
  assertTest('3. "hii" classifies as CONVERSATIONAL', hiiResult.intent === 'CONVERSATIONAL', `Expected CONVERSATIONAL, got ${hiiResult.intent}`);

  // 4. "hey" -> conversational, no SQL
  const heyResult = IntentClassificationService.classify('hey');
  assertTest('4. "hey" classifies as CONVERSATIONAL', heyResult.intent === 'CONVERSATIONAL', `Expected CONVERSATIONAL, got ${heyResult.intent}`);

  // 5. "thanks" -> conversational, no SQL
  const thanksResult = IntentClassificationService.classify('thanks');
  assertTest('5. "thanks" classifies as CONVERSATIONAL', thanksResult.intent === 'CONVERSATIONAL', `Expected CONVERSATIONAL, got ${thanksResult.intent}`);

  // 6. "thank you" -> conversational, no SQL
  const thankYouResult = IntentClassificationService.classify('thank you');
  assertTest('6. "thank you" classifies as CONVERSATIONAL', thankYouResult.intent === 'CONVERSATIONAL', `Expected CONVERSATIONAL, got ${thankYouResult.intent}`);

  // 7. "good morning" -> conversational, no SQL
  const morningResult = IntentClassificationService.classify('good morning');
  assertTest('7. "good morning" classifies as CONVERSATIONAL', morningResult.intent === 'CONVERSATIONAL', `Expected CONVERSATIONAL, got ${morningResult.intent}`);

  // 8. "how are you" -> conversational, no SQL
  const howAreYouResult = IntentClassificationService.classify('how are you');
  assertTest('8. "how are you" classifies as CONVERSATIONAL', howAreYouResult.intent === 'CONVERSATIONAL', `Expected CONVERSATIONAL, got ${howAreYouResult.intent}`);

  // 9. "How many customers are there?" -> DATA_QUERY
  const qCustomers = IntentClassificationService.classify('How many customers are there?');
  assertTest('9. "How many customers are there?" classifies as DATA_QUERY', qCustomers.intent === 'DATA_QUERY', `Expected DATA_QUERY, got ${qCustomers.intent}`);

  // 10. "Show total sales by month" -> DATA_QUERY
  const qSalesByMonth = IntentClassificationService.classify('Show total sales by month');
  assertTest('10. "Show total sales by month" classifies as DATA_QUERY', qSalesByMonth.intent === 'DATA_QUERY', `Expected DATA_QUERY, got ${qSalesByMonth.intent}`);

  // 11. "Which 10 customers generated the most revenue?" -> DATA_QUERY
  const qTopCustomers = IntentClassificationService.classify('Which 10 customers generated the most revenue?');
  assertTest('11. "Which 10 customers generated the most revenue?" classifies as DATA_QUERY', qTopCustomers.intent === 'DATA_QUERY', `Expected DATA_QUERY, got ${qTopCustomers.intent}`);

  // 12. "What is the average order value?" -> DATA_QUERY
  const qAov = IntentClassificationService.classify('What is the average order value?');
  assertTest('12. "What is the average order value?" classifies as DATA_QUERY', qAov.intent === 'DATA_QUERY', `Expected DATA_QUERY, got ${qAov.intent}`);

  // 13. "How do I create a dashboard?" -> HELP
  const helpDashboard = IntentClassificationService.classify('How do I create a dashboard?');
  assertTest('13. "How do I create a dashboard?" classifies as HELP', helpDashboard.intent === 'HELP', `Expected HELP, got ${helpDashboard.intent}`);
  assertTest('13. Help response explains dashboards', Boolean(helpDashboard.response && helpDashboard.response.includes('Dashboard')), 'Help response missing dashboard guidance');

  // 14. "How can I export CSV?" -> HELP
  const helpExport = IntentClassificationService.classify('How can I export CSV?');
  assertTest('14. "How can I export CSV?" classifies as HELP', helpExport.intent === 'HELP', `Expected HELP, got ${helpExport.intent}`);
  assertTest('14. Help response explains export', Boolean(helpExport.response && helpExport.response.includes('Export')), 'Help response missing export guidance');

  // 15. "How do I connect PostgreSQL?" -> HELP
  const helpConnect = IntentClassificationService.classify('How do I connect PostgreSQL?');
  assertTest('15. "How do I connect PostgreSQL?" classifies as HELP', helpConnect.intent === 'HELP', `Expected HELP, got ${helpConnect.intent}`);
  assertTest('15. Help response explains connection', Boolean(helpConnect.response && helpConnect.response.includes('Connect Database')), 'Help response missing connection guidance');

  // 16. "sales" -> AMBIGUOUS, clarification requested
  const ambSales = IntentClassificationService.classify('sales');
  assertTest('16. "sales" classifies as AMBIGUOUS', ambSales.intent === 'AMBIGUOUS', `Expected AMBIGUOUS, got ${ambSales.intent}`);
  assertTest('16. Clarification question asks about sales', Boolean(ambSales.clarificationQuestion && ambSales.clarificationQuestion.includes('sales')), 'Missing sales clarification question');
  assertTest('16. Clarification options provided', Boolean(ambSales.clarificationOptions && ambSales.clarificationOptions.length >= 2), 'Missing clarification options');

  // 17. Verify AiAssistantService.generateSql handles "hi" without executing SQL or requiring database
  const serviceHiResult = await AiAssistantService.generateSql({
    question: 'hi',
    sessionId: 'test-intent-session'
  });
  assertTest('17. generateSql("hi") returns intent CONVERSATIONAL', serviceHiResult.intent === 'CONVERSATIONAL', `Expected CONVERSATIONAL, got ${serviceHiResult.intent}`);
  assertTest('17. generateSql("hi") returns empty sql string', serviceHiResult.sql === '', `Expected empty SQL, got "${serviceHiResult.sql}"`);
  assertTest('17. generateSql("hi") has conversational response', Boolean(serviceHiResult.conversationalResponse), 'Missing conversational response');
  assertTest('17. generateSql("hi") does NOT contain fallback SELECT statement', !serviceHiResult.sql.toLowerCase().includes('select'), 'Fallback SELECT was generated for "hi"');

  // 18. Verify AiAssistantService.generateSql handles "sales" with clarification and NO fallback SELECT
  const serviceSalesResult = await AiAssistantService.generateSql({
    question: 'sales',
    sessionId: 'test-intent-session'
  });
  assertTest('18. generateSql("sales") returns intent AMBIGUOUS', serviceSalesResult.intent === 'AMBIGUOUS', `Expected AMBIGUOUS, got ${serviceSalesResult.intent}`);
  assertTest('18. generateSql("sales") returns clarificationNeeded = true', serviceSalesResult.clarificationNeeded === true, 'Expected clarificationNeeded = true');
  assertTest('18. generateSql("sales") returns empty sql string (NO fallback SELECT)', serviceSalesResult.sql === '', `Expected empty SQL, got "${serviceSalesResult.sql}"`);

  // 19. Verify AiAssistantService.generateSql handles "How do I create a dashboard?" as HELP with NO SQL
  const serviceHelpResult = await AiAssistantService.generateSql({
    question: 'How do I create a dashboard?',
    sessionId: 'test-intent-session'
  });
  assertTest('19. generateSql("How do I create a dashboard?") returns intent HELP', serviceHelpResult.intent === 'HELP', `Expected HELP, got ${serviceHelpResult.intent}`);
  assertTest('19. generateSql("How do I create a dashboard?") returns empty sql string', serviceHelpResult.sql === '', `Expected empty SQL, got "${serviceHelpResult.sql}"`);

  return results;
}
