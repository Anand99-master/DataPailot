import { AiProviderRegistry } from './providers/AiProviderRegistry';
import { AiProviderStore, SanitizedAiProviderConfig, SaveAiProviderInput } from './AiProviderStore';
import { AiGenerationParams, AiGenerationResponse, AiModelInfo, AiProviderRuntimeConfig } from './providers/IAiProviderAdapter';
import { Logger } from '../utils/logger';

export class AiProviderService {
  public static getSanitizedConfig(): SanitizedAiProviderConfig {
    const registry = AiProviderRegistry.getInstance();
    const store = AiProviderStore.getInstance();
    const raw = store.getRawConfig();
    const adapter = registry.getAdapter(raw.providerId);
    const caps = adapter.capabilities;

    const hasApiKey = Boolean(raw.apiKey && raw.apiKey.trim().length > 0);
    const isConfigured = caps.requiresApiKey ? hasApiKey : true;

    return {
      providerId: caps.id,
      providerName: caps.name,
      model: raw.model || caps.defaultModel,
      baseUrl: raw.baseUrl || caps.defaultBaseUrl || '',
      hasApiKey,
      requiresApiKey: caps.requiresApiKey,
      supportsBaseUrl: caps.supportsBaseUrl,
      isConfigured,
      updatedAt: raw.updatedAt
    };
  }

  public static listProviders() {
    return AiProviderRegistry.getInstance().getAllCapabilities();
  }

  public static async testConnection(input: {
    providerId: string;
    model?: string;
    apiKey?: string;
    baseUrl?: string;
  }): Promise<{ success: boolean; latencyMs?: number; error?: string }> {
    const registry = AiProviderRegistry.getInstance();
    const store = AiProviderStore.getInstance();
    const adapter = registry.getAdapter(input.providerId);

    let apiKey = input.apiKey?.trim();
    // If testing current provider and apiKey field was left blank/masked, use stored key
    if (!apiKey) {
      const current = store.getRawConfig();
      if (current.providerId === input.providerId) {
        apiKey = current.apiKey;
      }
    }

    const runtimeConfig: AiProviderRuntimeConfig = {
      providerId: adapter.capabilities.id,
      model: input.model || adapter.capabilities.defaultModel,
      apiKey,
      baseUrl: input.baseUrl || adapter.capabilities.defaultBaseUrl
    };

    return await adapter.testConnection(runtimeConfig);
  }

  public static async listModels(input?: {
    providerId?: string;
    apiKey?: string;
    baseUrl?: string;
  }): Promise<AiModelInfo[]> {
    const registry = AiProviderRegistry.getInstance();
    const store = AiProviderStore.getInstance();
    const providerId = input?.providerId || store.getRawConfig().providerId;
    const adapter = registry.getAdapter(providerId);

    let apiKey = input?.apiKey?.trim();
    if (!apiKey) {
      const current = store.getRawConfig();
      if (current.providerId === providerId) {
        apiKey = current.apiKey;
      }
    }

    const runtimeConfig: AiProviderRuntimeConfig = {
      providerId: adapter.capabilities.id,
      model: adapter.capabilities.defaultModel,
      apiKey,
      baseUrl: input?.baseUrl || adapter.capabilities.defaultBaseUrl
    };

    return await adapter.listModels(runtimeConfig);
  }

  public static saveConfig(input: SaveAiProviderInput): SanitizedAiProviderConfig {
    const store = AiProviderStore.getInstance();
    store.saveConfig(input);
    Logger.info(`AI Provider configuration updated to '${input.providerId}' using model '${input.model}'`);
    return this.getSanitizedConfig();
  }

  public static async generateContent(params: AiGenerationParams): Promise<AiGenerationResponse> {
    const registry = AiProviderRegistry.getInstance();
    const store = AiProviderStore.getInstance();
    const raw = store.getRawConfig();
    const adapter = registry.getAdapter(raw.providerId);

    const runtimeConfig: AiProviderRuntimeConfig = {
      providerId: adapter.capabilities.id,
      model: params.model || raw.model || adapter.capabilities.defaultModel,
      apiKey: raw.apiKey,
      baseUrl: raw.baseUrl
    };

    return await adapter.generateText(runtimeConfig, params);
  }

  public static isConfigured(): boolean {
    const config = this.getSanitizedConfig();
    return config.isConfigured;
  }
}
