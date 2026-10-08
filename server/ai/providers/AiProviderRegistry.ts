import { IAiProviderAdapter, AiProviderCapabilities } from './IAiProviderAdapter';
import { GeminiProvider } from './GeminiProvider';
import { OpenAICompatibleProvider } from './OpenAICompatibleProvider';

export class AiProviderRegistry {
  private static instance: AiProviderRegistry;
  private adapters: Map<string, IAiProviderAdapter> = new Map();

  private constructor() {
    // 1. Google Gemini
    this.register(new GeminiProvider());

    // 2. OpenAI
    this.register(new OpenAICompatibleProvider({
      id: 'openai',
      name: 'OpenAI',
      requiresApiKey: true,
      defaultBaseUrl: 'https://api.openai.com/v1',
      defaultModel: 'gpt-4o-mini',
      knownModels: ['gpt-4o', 'gpt-4o-mini', 'o3-mini', 'gpt-4-turbo']
    }));

    // 3. Ollama
    this.register(new OpenAICompatibleProvider({
      id: 'ollama',
      name: 'Ollama (Local)',
      requiresApiKey: false,
      defaultBaseUrl: 'http://localhost:11434/v1',
      defaultModel: 'llama3',
      knownModels: ['llama3', 'mistral', 'deepseek-r1', 'qwen2.5-coder', 'phi3']
    }));

    // 4. OpenRouter
    const openRouterModel = (process.env.OPENROUTER_MODEL || 'nvidia/nemotron-3-ultra-550b-a55b:free').trim();
    this.register(new OpenAICompatibleProvider({
      id: 'openrouter',
      name: 'OpenRouter',
      requiresApiKey: true,
      defaultBaseUrl: process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1',
      defaultModel: openRouterModel,
      knownModels: [
        'nvidia/nemotron-3-ultra-550b-a55b:free',
        'nvidia/nemotron-3.5-lightning:free',
        'meta-llama/llama-3.3-70b-instruct:free',
        'meta-llama/llama-3.3-70b-instruct',
        'anthropic/claude-3.5-sonnet',
        'deepseek/deepseek-chat',
        'google/gemini-2.5-flash'
      ]
    }));

    // 5. Groq
    this.register(new OpenAICompatibleProvider({
      id: 'groq',
      name: 'Groq',
      requiresApiKey: true,
      defaultBaseUrl: 'https://api.groq.com/openai/v1',
      defaultModel: 'llama-3.3-70b-versatile',
      knownModels: ['llama-3.3-70b-versatile', 'mixtral-8x7b-32768', 'deepseek-r1-distill-llama-70b']
    }));

    // 6. Custom OpenAI-Compatible API
    this.register(new OpenAICompatibleProvider({
      id: 'openai_compatible',
      name: 'Custom OpenAI-Compatible API',
      requiresApiKey: false,
      defaultBaseUrl: 'http://localhost:8000/v1',
      defaultModel: 'custom-model',
      knownModels: ['custom-model']
    }));
  }

  public static getInstance(): AiProviderRegistry {
    if (!AiProviderRegistry.instance) {
      AiProviderRegistry.instance = new AiProviderRegistry();
    }
    return AiProviderRegistry.instance;
  }

  public register(adapter: IAiProviderAdapter): void {
    this.adapters.set(adapter.capabilities.id, adapter);
  }

  public getAdapter(providerId: string): IAiProviderAdapter {
    const adapter = this.adapters.get(providerId);
    if (!adapter) {
      // Default to Gemini if provider is unknown
      return this.adapters.get('gemini')!;
    }
    return adapter;
  }

  public getAllCapabilities(): AiProviderCapabilities[] {
    return Array.from(this.adapters.values()).map(a => a.capabilities);
  }
}
