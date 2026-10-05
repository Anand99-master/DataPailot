import { AiProviderRegistry } from '../server/ai/providers/AiProviderRegistry';
import { AiProviderStore } from '../server/ai/AiProviderStore';
import { AiProviderService } from '../server/ai/AiProviderService';
import { AiAssistantService } from '../server/ai/AiAssistantService';
import { GeminiProvider } from '../server/ai/providers/GeminiProvider';
import { OpenAICompatibleProvider } from '../server/ai/providers/OpenAICompatibleProvider';

export async function runAiProviderSystemTests() {
  const results: { name: string; passed: boolean; error?: string }[] = [];

  const assertTest = (name: string, condition: boolean, errorMsg: string) => {
    if (condition) {
      results.push({ name, passed: true });
    } else {
      results.push({ name, passed: false, error: errorMsg });
    }
  };

  const registry = AiProviderRegistry.getInstance();
  const store = AiProviderStore.getInstance();

  // 1. Registry contains all 6 supported providers
  const allCaps = registry.getAllCapabilities();
  const providerIds = allCaps.map(c => c.id);
  const expectedProviders = ['gemini', 'openai', 'ollama', 'openrouter', 'groq', 'openai_compatible'];

  assertTest(
    '1. AiProviderRegistry registers all 6 supported providers',
    expectedProviders.every(id => providerIds.includes(id as any)),
    `Missing providers. Registered: ${providerIds.join(', ')}`
  );

  // 2. Gemini configuration capabilities
  const geminiAdapter = registry.getAdapter('gemini');
  assertTest('2. Gemini provider requires API key', geminiAdapter.capabilities.requiresApiKey === true, 'Gemini requiresApiKey false');
  assertTest('2. Gemini provider default model is gemini-3.8-flash', geminiAdapter.capabilities.defaultModel === 'gemini-3.8-flash', 'Gemini default model mismatch');

  // 3. OpenAI configuration capabilities
  const openaiAdapter = registry.getAdapter('openai');
  assertTest('3. OpenAI provider requires API key', openaiAdapter.capabilities.requiresApiKey === true, 'OpenAI requiresApiKey false');
  assertTest('3. OpenAI base URL defaults to https://api.openai.com/v1', openaiAdapter.capabilities.defaultBaseUrl === 'https://api.openai.com/v1', 'OpenAI base URL mismatch');

  // 4. Ollama local endpoint configuration capabilities
  const ollamaAdapter = registry.getAdapter('ollama');
  assertTest('4. Ollama API key is optional', ollamaAdapter.capabilities.requiresApiKey === false, 'Ollama requiresApiKey true');
  assertTest('4. Ollama base URL defaults to http://localhost:11434/v1', ollamaAdapter.capabilities.defaultBaseUrl === 'http://localhost:11434/v1', 'Ollama base URL mismatch');

  // 5. Custom OpenAI-compatible endpoint configuration capabilities
  const customAdapter = registry.getAdapter('openai_compatible');
  assertTest('5. Custom OpenAI-compatible provider supports custom base URL', customAdapter.capabilities.supportsBaseUrl === true, 'Custom adapter supportsBaseUrl false');

  // 6. Security: API Key is encrypted and NEVER exposed in sanitized configuration
  AiProviderService.saveConfig({
    providerId: 'openai',
    model: 'gpt-4o-mini',
    apiKey: 'sk-secret-test-key-12345',
    baseUrl: 'https://api.openai.com/v1'
  });

  const sanitized = AiProviderService.getSanitizedConfig();
  assertTest('6. Sanitized config indicates hasApiKey = true', sanitized.hasApiKey === true, 'Sanitized config hasApiKey false');
  assertTest('6. Sanitized config does NOT expose apiKey property', !('apiKey' in sanitized), 'Sanitized config exposed raw apiKey');
  assertTest('6. Sanitized config contains active provider ID and model', sanitized.providerId === 'openai' && sanitized.model === 'gpt-4o-mini', 'Sanitized config provider/model mismatch');

  // 7. Decryption works server-side for internal provider calls
  const raw = store.getRawConfig();
  assertTest('7. Server-side decryption retrieves valid API key internally', raw.apiKey === 'sk-secret-test-key-12345', 'Server-side key decryption failed');

  // 8. Switching provider to Ollama
  AiProviderService.saveConfig({
    providerId: 'ollama',
    model: 'llama3',
    baseUrl: 'http://localhost:11434/v1'
  });

  const ollamaSanitized = AiProviderService.getSanitizedConfig();
  assertTest('8. Switching provider updates active provider to Ollama', ollamaSanitized.providerId === 'ollama' && ollamaSanitized.model === 'llama3', 'Switching provider to Ollama failed');

  // 9. Provider unavailable / connection test error handling
  const unreachableTest = await AiProviderService.testConnection({
    providerId: 'ollama',
    baseUrl: 'http://127.0.0.1:59999/v1', // Unreachable port
    model: 'llama3'
  });

  assertTest(
    '9. Unreachable local provider returns clear connection error without crashing application',
    unreachableTest.success === false && Boolean(unreachableTest.error),
    'Expected connection test failure for unreachable port'
  );

  // 10. Invalid API key error handling simulation for OpenAI
  const invalidKeyAdapter = new OpenAICompatibleProvider({
    id: 'openai',
    name: 'OpenAI',
    requiresApiKey: true,
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini'
  });

  let generateError: string | null = null;
  try {
    await invalidKeyAdapter.generateText(
      { providerId: 'openai', model: 'invalid-model-12345', apiKey: 'sk-invalid-key' },
      { contents: 'SELECT 1' }
    );
  } catch (err: any) {
    generateError = err?.message || String(err);
  }

  assertTest(
    '10. Invalid API key or model returns descriptive provider error message',
    Boolean(generateError) && (generateError!.includes('API key') || generateError!.includes('401') || generateError!.includes('404') || generateError!.includes('OpenAI')),
    `Expected provider error message, got "${generateError}"`
  );

  // 11. Restore Gemini default configuration
  AiProviderService.saveConfig({
    providerId: 'gemini',
    model: 'gemini-3.8-flash'
  });

  const restoredConfig = AiProviderService.getSanitizedConfig();
  assertTest('11. Restored Gemini active configuration', restoredConfig.providerId === 'gemini' && restoredConfig.model === 'gemini-3.8-flash', 'Restoring Gemini config failed');

  // 12. Verify all 6 providers save and sanitize successfully
  const providerTestCases: Array<{
    providerId: 'gemini' | 'openai' | 'ollama' | 'openrouter' | 'groq' | 'openai_compatible';
    model: string;
    apiKey?: string;
    baseUrl?: string;
  }> = [
    { providerId: 'gemini', model: 'gemini-3.8-flash', apiKey: 'AIzaSyTestKey' },
    { providerId: 'ollama', model: 'llama3', baseUrl: 'http://localhost:11434/v1' },
    { providerId: 'openai', model: 'gpt-4o-mini', apiKey: 'sk-proj-test1234' },
    { providerId: 'openrouter', model: 'anthropic/claude-3.5-sonnet', apiKey: 'sk-or-v1-test' },
    { providerId: 'groq', model: 'llama-3.3-70b-versatile', apiKey: 'gsk_test1234' },
    { providerId: 'openai_compatible', model: 'mistral-7b', baseUrl: 'http://localhost:8000/v1' }
  ];

  for (const tc of providerTestCases) {
    const saved = AiProviderService.saveConfig(tc);
    assertTest(
      `12. Save provider "${tc.providerId}" updates active provider and model`,
      saved.providerId === tc.providerId && saved.model === tc.model,
      `Failed saving provider ${tc.providerId}`
    );
    assertTest(
      `12. Save provider "${tc.providerId}" never returns plaintext API key`,
      !('apiKey' in saved) && !('encryptedApiKey' in saved),
      `Plaintext or internal key leaked for provider ${tc.providerId}`
    );
  }

  // 13. Verify Ollama specific save and status verification
  const ollamaSaved = AiProviderService.saveConfig({
    providerId: 'ollama',
    model: 'llama3',
    baseUrl: 'http://localhost:11434/v1'
  });
  assertTest(
    '13. Ollama save persists correctly with isConfigured = true and hasApiKey = false',
    ollamaSaved.providerId === 'ollama' &&
    ollamaSaved.baseUrl === 'http://localhost:11434/v1' &&
    ollamaSaved.isConfigured === true &&
    ollamaSaved.hasApiKey === false,
    'Ollama configuration verification failed'
  );

  // 14. Verify disk persistence & AES encryption on disk
  const fs = await import('fs');
  const path = await import('path');
  const configPath = path.join(process.cwd(), 'data', 'ai_provider_config.json');
  assertTest('14. ai_provider_config.json exists on disk', fs.existsSync(configPath), 'Config file missing on disk');

  // Save with secret key to verify disk encryption
  const secretKey = 'super-secret-api-key-test-999';
  AiProviderService.saveConfig({
    providerId: 'groq',
    model: 'llama-3.3-70b-versatile',
    apiKey: secretKey
  });

  const diskContent = fs.readFileSync(configPath, 'utf8');
  assertTest(
    '14. Disk storage does NOT contain raw secret API key in plain text',
    !diskContent.includes(secretKey),
    'CRITICAL SECURITY: Secret API key was found in plain text in config JSON'
  );
  assertTest(
    '14. Disk storage contains encryptedApiKey structure',
    diskContent.includes('encryptedApiKey') && diskContent.includes('ciphertext'),
    'Encrypted key payload missing on disk'
  );

  // 15. Verify clean restoration to Gemini
  AiProviderService.saveConfig({
    providerId: 'gemini',
    model: 'gemini-3.8-flash'
  });

  return results;
}
