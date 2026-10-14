import { GoogleGenAI } from '@google/genai';
import { Logger } from '../../utils/logger';
import {
  IAiProviderAdapter,
  AiProviderCapabilities,
  AiGenerationParams,
  AiGenerationResponse,
  AiModelInfo,
  AiProviderRuntimeConfig
} from './IAiProviderAdapter';
import { getAiRequestTimeoutMs, isAiTimeoutError, AiTimeoutError, AI_TIMEOUT_USER_MESSAGE } from '../AiTimeoutService';

export class GeminiProvider implements IAiProviderAdapter {
  public readonly capabilities: AiProviderCapabilities = {
    id: 'gemini',
    name: 'Google Gemini',
    requiresApiKey: true,
    supportsBaseUrl: false,
    defaultModel: 'gemini-3.8-flash',
    knownModels: ['gemini-3.8-flash', 'gemini-3.1-pro-preview', 'gemini-3.1-flash-lite']
  };

  private getApiKey(config: AiProviderRuntimeConfig): string {
    const configuredKey = config.apiKey?.trim();
    if (configuredKey) return configuredKey;
    const envKey = process.env.GEMINI_API_KEY?.trim();
    if (envKey) return envKey;
    return '';
  }

  private getClient(config: AiProviderRuntimeConfig, timeoutMs?: number): GoogleGenAI {
    const apiKey = this.getApiKey(config);
    if (!apiKey) {
      throw new Error('Gemini API key is required. Please set API key in AI Provider Settings or GEMINI_API_KEY env secret.');
    }
    const effectiveTimeout = timeoutMs || getAiRequestTimeoutMs();
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: effectiveTimeout,
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
  }

  public async testConnection(config: AiProviderRuntimeConfig): Promise<{ success: boolean; latencyMs?: number; error?: string }> {
    if (process.env.SKIP_LIVE_GEMINI === 'true' || process.env.GEMINI_QUOTA_EXCEEDED === 'true') {
      return {
        success: false,
        latencyMs: 0,
        error: 'SKIPPED - Gemini quota unavailable'
      };
    }
    const startTime = Date.now();
    try {
      const apiKey = this.getApiKey(config);
      if (!apiKey) {
        return {
          success: false,
          latencyMs: Date.now() - startTime,
          error: 'Gemini API key is missing.'
        };
      }

      const ai = this.getClient(config);
      const model = config.model || this.capabilities.defaultModel;

      await ai.models.generateContent({
        model,
        contents: 'ping'
      });

      return {
        success: true,
        latencyMs: Date.now() - startTime
      };
    } catch (err: any) {
      const msg = err?.message || String(err);
      if (msg.includes('401') || msg.includes('API_KEY_INVALID')) {
        return {
          success: false,
          latencyMs: Date.now() - startTime,
          error: 'Invalid Gemini API key.'
        };
      }
      if (msg.includes('404') || msg.includes('NOT_FOUND')) {
        return {
          success: false,
          latencyMs: Date.now() - startTime,
          error: `Gemini model '${config.model || this.capabilities.defaultModel}' not found.`
        };
      }
      return {
        success: false,
        latencyMs: Date.now() - startTime,
        error: `Gemini connection error: ${msg.substring(0, 200)}`
      };
    }
  }

  public async listModels(config: AiProviderRuntimeConfig): Promise<AiModelInfo[]> {
    try {
      const apiKey = this.getApiKey(config);
      if (!apiKey) {
        return this.capabilities.knownModels.map(m => ({ id: m }));
      }

      const ai = this.getClient(config);
      const res = await ai.models.list();
      const modelsList: AiModelInfo[] = [];

      for await (const m of res) {
        const cleanName = (m.name || '').replace(/^models\//, '');
        if (cleanName.includes('gemini')) {
          modelsList.push({ id: cleanName, name: m.displayName || cleanName });
        }
      }

      if (modelsList.length > 0) return modelsList;
      return this.capabilities.knownModels.map(m => ({ id: m }));
    } catch {
      return this.capabilities.knownModels.map(m => ({ id: m }));
    }
  }

  public async generateText(config: AiProviderRuntimeConfig, params: AiGenerationParams): Promise<AiGenerationResponse> {
    if (process.env.SKIP_LIVE_GEMINI === 'true' || process.env.GEMINI_QUOTA_EXCEEDED === 'true') {
      throw new Error('SKIPPED - Gemini quota unavailable');
    }

    const timeoutMs = params.timeoutMs || getAiRequestTimeoutMs({ isComplex: params.isComplex });
    const ai = this.getClient(config, timeoutMs);
    const model = (params.model || config.model || this.capabilities.defaultModel).trim();

    let formattedContents: any;
    if (typeof params.contents === 'string') {
      formattedContents = params.contents;
    } else if (Array.isArray(params.contents)) {
      formattedContents = params.contents.map(item => ({
        role: item.role === 'assistant' ? 'model' : item.role,
        parts: item.parts
      }));
    }

    const genConfig: any = {};
    if (params.temperature !== undefined) {
      genConfig.temperature = params.temperature;
    }
    if (params.responseMimeType) {
      genConfig.responseMimeType = params.responseMimeType;
    }
    if (params.systemInstruction) {
      genConfig.systemInstruction = params.systemInstruction;
    }

    try {
      const res = await ai.models.generateContent({
        model,
        contents: formattedContents,
        config: genConfig
      });

      return {
        text: res.text || '',
        modelUsed: model,
        providerId: this.capabilities.id
      };
    } catch (err: any) {
      if (isAiTimeoutError(err)) {
        Logger.error('Gemini request timed out', {
          model,
          timeoutMs,
          error: String(err?.message || err)
        });
        throw new AiTimeoutError(AI_TIMEOUT_USER_MESSAGE);
      }

      const errorStr = String(err?.message || err || '');

      if (errorStr.includes('404') || errorStr.includes('NOT_FOUND')) {
        throw new Error(`Gemini model '${model}' is not available. Please select a valid model in AI Provider Settings.`);
      }
      if (errorStr.includes('401') || errorStr.includes('API_KEY_INVALID')) {
        throw new Error('Invalid Gemini API key. Please update key in AI Provider Settings.');
      }
      if (errorStr.includes('RESOURCE_EXHAUSTED') || errorStr.includes('429')) {
        throw new Error('Gemini quota or rate limit exceeded. Please wait a moment and retry, or configure an alternative AI provider.');
      }

      try {
        const parsed = JSON.parse(err.message || errorStr);
        if (parsed?.error?.message) {
          throw new Error(`Gemini error: ${parsed.error.message}`);
        }
      } catch (parseErr: any) {
        if (parseErr?.message?.startsWith('Gemini error:')) throw parseErr;
      }

      throw err;
    }
  }
}
