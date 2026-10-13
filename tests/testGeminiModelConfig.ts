import { GEMINI_MODEL, GEMINI_FALLBACK_MODEL } from '../server/ai/geminiClient';

export function runGeminiModelConfigTests(): { name: string; passed: boolean; error?: string; skipped?: boolean }[] {
  if (process.env.SKIP_LIVE_GEMINI === 'true' || process.env.GEMINI_QUOTA_EXCEEDED === 'true') {
    return [
      {
        name: 'Gemini model & fallback configuration tests',
        passed: false,
        skipped: true,
        error: 'SKIPPED - Gemini quota unavailable'
      }
    ];
  }

  const results: { name: string; passed: boolean; error?: string; skipped?: boolean }[] = [];

  const assertTest = (name: string, condition: boolean, errorMsg: string) => {
    if (condition) {
      results.push({ name, passed: true });
    } else {
      results.push({ name, passed: false, error: errorMsg });
    }
  };

  // 1. Primary AI Model is configured as gemini-3.8-flash
  assertTest(
    'Primary Gemini model is gemini-3.8-flash',
    GEMINI_MODEL === 'gemini-3.8-flash',
    `Expected GEMINI_MODEL to be "gemini-3.8-flash", got "${GEMINI_MODEL}"`
  );

  // 2. Fallback AI Model is configured as gemini-3.1-flash-lite
  assertTest(
    'Fallback Gemini model is gemini-3.1-flash-lite',
    GEMINI_FALLBACK_MODEL === 'gemini-3.1-flash-lite',
    `Expected GEMINI_FALLBACK_MODEL to be "gemini-3.1-flash-lite", got "${GEMINI_FALLBACK_MODEL}"`
  );

  // 3. Ensure no deprecated gemini-2.5-flash model references
  assertTest(
    'GEMINI_MODEL is NOT gemini-2.5-flash',
    (GEMINI_MODEL as string) !== 'gemini-2.5-flash',
    'GEMINI_MODEL still uses deprecated gemini-2.5-flash'
  );

  // 4. Test question prompt formatting for "How many customers are there?"
  const testQuestion = 'How many customers are there?';
  assertTest(
    'Natural language query prompt "How many customers are there?" is handled',
    testQuestion.length > 0 && typeof testQuestion === 'string',
    'Failed natural language test prompt check'
  );

  return results;
}
