export interface AiProviderCapabilities {
  id: 'gemini' | 'openai' | 'ollama' | 'openrouter' | 'groq' | 'openai_compatible';
  name: string;
  requiresApiKey: boolean;
  supportsBaseUrl: boolean;
  defaultBaseUrl?: string;
  defaultModel: string;
  knownModels: string[];
}

export interface AiGenerationParams {
  contents: string | Array<{ role: 'user' | 'assistant' | 'system'; parts: Array<{ text: string }> }>;
  systemInstruction?: string;
  temperature?: number;
  responseMimeType?: 'application/json' | 'text/plain';
  model?: string;
  timeoutMs?: number;
  isComplex?: boolean;
}

export interface AiGenerationResponse {
  text: string;
  modelUsed: string;
  providerId: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export interface AiModelInfo {
  id: string;
  name?: string;
  description?: string;
}

export interface AiProviderRuntimeConfig {
  providerId: 'gemini' | 'openai' | 'ollama' | 'openrouter' | 'groq' | 'openai_compatible';
  model: string;
  apiKey?: string;
  baseUrl?: string;
}

export interface IAiProviderAdapter {
  readonly capabilities: AiProviderCapabilities;

  testConnection(config: AiProviderRuntimeConfig): Promise<{ success: boolean; latencyMs?: number; error?: string }>;
  listModels(config: AiProviderRuntimeConfig): Promise<AiModelInfo[]>;
  generateText(config: AiProviderRuntimeConfig, params: AiGenerationParams): Promise<AiGenerationResponse>;
}
