import {
  IAiProviderAdapter,
  AiProviderCapabilities,
  AiGenerationParams,
  AiGenerationResponse,
  AiModelInfo,
  AiProviderRuntimeConfig
} from './IAiProviderAdapter';
import { Logger } from '../../utils/logger';

export class OpenAICompatibleProvider implements IAiProviderAdapter {
  public readonly capabilities: AiProviderCapabilities;

  constructor(
    capabilitiesOverride?: Partial<AiProviderCapabilities>
  ) {
    this.capabilities = {
      id: capabilitiesOverride?.id || 'openai_compatible',
      name: capabilitiesOverride?.name || 'Custom OpenAI-Compatible',
      requiresApiKey: capabilitiesOverride?.requiresApiKey ?? false,
      supportsBaseUrl: true,
      defaultBaseUrl: capabilitiesOverride?.defaultBaseUrl || '',
      defaultModel: capabilitiesOverride?.defaultModel || 'custom-model',
      knownModels: capabilitiesOverride?.knownModels || ['custom-model']
    };
  }

  protected getResolvedBaseUrl(config: AiProviderRuntimeConfig): string {
    const raw = (config.baseUrl || this.capabilities.defaultBaseUrl || '').trim();
    if (!raw) {
      if (this.capabilities.id === 'openai') return 'https://api.openai.com/v1';
      if (this.capabilities.id === 'groq') return 'https://api.groq.com/openai/v1';
      if (this.capabilities.id === 'openrouter') return 'https://openrouter.ai/api/v1';
      if (this.capabilities.id === 'ollama') return 'http://localhost:11434/v1';
      throw new Error(`Base URL is required for ${this.capabilities.name}`);
    }
    // Remove trailing slashes
    return raw.replace(/\/+$/, '');
  }

  protected getHeaders(config: AiProviderRuntimeConfig): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };

    if (config.apiKey && config.apiKey.trim().length > 0) {
      headers['Authorization'] = `Bearer ${config.apiKey.trim()}`;
    }

    if (this.capabilities.id === 'openrouter') {
      headers['HTTP-Referer'] = 'https://datapilot.app';
      headers['X-Title'] = 'DataPilot SQL AI';
    }

    return headers;
  }

  public async testConnection(config: AiProviderRuntimeConfig): Promise<{ success: boolean; latencyMs?: number; error?: string }> {
    const startTime = Date.now();
    try {
      const baseUrl = this.getResolvedBaseUrl(config);
      const url = `${baseUrl}/models`;
      const response = await fetch(url, {
        method: 'GET',
        headers: this.getHeaders(config),
        signal: AbortSignal.timeout(5000)
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        if (response.status === 401 || response.status === 403) {
          return {
            success: false,
            latencyMs: Date.now() - startTime,
            error: `Authentication failed (${response.status}): Check API key for ${this.capabilities.name}.`
          };
        }
        if (response.status === 404) {
          return {
            success: false,
            latencyMs: Date.now() - startTime,
            error: `Endpoint not found (404) at ${url}. Verify Base URL.`
          };
        }
        return {
          success: false,
          latencyMs: Date.now() - startTime,
          error: `${this.capabilities.name} returned HTTP ${response.status}: ${errorText.substring(0, 200)}`
        };
      }

      return {
        success: true,
        latencyMs: Date.now() - startTime
      };
    } catch (err: any) {
      const msg = err?.message || String(err);
      if (msg.includes('ECONNREFUSED') || msg.includes('fetch failed')) {
        return {
          success: false,
          latencyMs: Date.now() - startTime,
          error: `Could not connect to ${this.capabilities.name}. Verify service is running and Base URL is reachable.`
        };
      }
      return {
        success: false,
        latencyMs: Date.now() - startTime,
        error: `Connection test failed: ${msg}`
      };
    }
  }

  public async listModels(config: AiProviderRuntimeConfig): Promise<AiModelInfo[]> {
    try {
      const baseUrl = this.getResolvedBaseUrl(config);
      const response = await fetch(`${baseUrl}/models`, {
        method: 'GET',
        headers: this.getHeaders(config),
        signal: AbortSignal.timeout(5000)
      });

      if (!response.ok) {
        return this.capabilities.knownModels.map(m => ({ id: m }));
      }

      const data = await response.json() as any;
      const list = data?.data || data?.models || [];
      if (Array.isArray(list) && list.length > 0) {
        return list.map((item: any) => ({
          id: item.id || item.name || String(item),
          name: item.name || item.id
        }));
      }

      return this.capabilities.knownModels.map(m => ({ id: m }));
    } catch {
      return this.capabilities.knownModels.map(m => ({ id: m }));
    }
  }

  public async generateText(config: AiProviderRuntimeConfig, params: AiGenerationParams): Promise<AiGenerationResponse> {
    const baseUrl = this.getResolvedBaseUrl(config);
    const model = (params.model || config.model || this.capabilities.defaultModel).trim();

    if (this.capabilities.requiresApiKey && (!config.apiKey || !config.apiKey.trim())) {
      throw new Error(`Missing API key for ${this.capabilities.name}. Please configure your API key in AI Provider Settings.`);
    }

    // Standardize prompt/messages payload
    const messages: Array<{ role: string; content: string }> = [];

    if (params.systemInstruction) {
      messages.push({ role: 'system', content: params.systemInstruction });
    }

    if (typeof params.contents === 'string') {
      messages.push({ role: 'user', content: params.contents });
    } else if (Array.isArray(params.contents)) {
      params.contents.forEach(item => {
        const textParts = item.parts.map(p => p.text).join('\n');
        messages.push({ role: item.role, content: textParts });
      });
    }

    const requestBody: Record<string, any> = {
      model,
      messages,
      temperature: params.temperature ?? 0.1,
      max_tokens: 4096
    };

    // Models like Nemotron on OpenRouter do not support response_format: { type: 'json_object' }
    const isNemotron = model.toLowerCase().includes('nemotron');
    if (params.responseMimeType === 'application/json' && !isNemotron) {
      requestBody.response_format = { type: 'json_object' };
    }

    const timeoutMs = Number(process.env.AI_REQUEST_TIMEOUT_MS) || 30000;

    let response: Response;
    try {
      response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: this.getHeaders(config),
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (err: any) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError' || err?.message?.includes('timeout') || err?.message?.includes('aborted')) {
        Logger.error(`${this.capabilities.name} request timed out`, {
          provider: this.capabilities.id,
          model,
          timeoutMs
        });
        throw new Error(`${this.capabilities.name} request timed out after ${Math.round(timeoutMs / 1000)} seconds. Check provider latency or choose a faster model.`);
      }
      throw err;
    }

    // Defensive retry: If 400 occurred and response_format was used, retry immediately without response_format
    if (!response.ok && response.status === 400 && requestBody.response_format) {
      const errText = await response.text().catch(() => '');
      Logger.warn(`${this.capabilities.name} returned 400 with response_format, retrying without structured format`, {
        provider: this.capabilities.id,
        model,
        error: errText.substring(0, 200)
      });
      delete requestBody.response_format;
      try {
        response = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: this.getHeaders(config),
          body: JSON.stringify(requestBody),
          signal: AbortSignal.timeout(timeoutMs)
        });
      } catch (retryErr: any) {
        if (retryErr?.name === 'TimeoutError' || retryErr?.name === 'AbortError') {
          throw new Error(`${this.capabilities.name} request timed out after ${Math.round(timeoutMs / 1000)} seconds.`);
        }
        throw retryErr;
      }
    }

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      let jsonErr: any;
      try { jsonErr = JSON.parse(errBody); } catch {}
      const errMsg = jsonErr?.error?.message || jsonErr?.message || jsonErr?.detail || errBody || response.statusText;

      Logger.error(`${this.capabilities.name} API error`, {
        provider: this.capabilities.id,
        model,
        status: response.status,
        statusText: response.statusText,
        error: typeof errMsg === 'string' ? errMsg.substring(0, 300) : 'Unknown error'
      });

      if (response.status === 401 || response.status === 403) {
        throw new Error(`Authentication failed (${response.status}) for ${this.capabilities.name}. Please verify your API key in AI Provider Settings.`);
      }
      if (response.status === 404) {
        throw new Error(`Model '${model}' not found or unsupported by ${this.capabilities.name}. Check the model name in AI Provider Settings.`);
      }
      if (response.status === 429) {
        throw new Error(`Rate limit or quota exceeded for ${this.capabilities.name}. Please try again later.`);
      }
      if (response.status === 400) {
        throw new Error(`${this.capabilities.name} rejected the request (HTTP 400): ${typeof errMsg === 'string' ? errMsg.substring(0, 200) : 'Check configured model and provider settings.'}`);
      }

      throw new Error(`${this.capabilities.name} API error (${response.status}): ${typeof errMsg === 'string' ? errMsg.substring(0, 300) : response.statusText}`);
    }

    const data = await response.json() as any;

    if (data?.error) {
      const errDetails = typeof data.error === 'string' ? data.error : (data.error.message || JSON.stringify(data.error));
      Logger.error(`${this.capabilities.name} returned error in response payload`, {
        provider: this.capabilities.id,
        model,
        error: errDetails
      });
      throw new Error(`${this.capabilities.name} rejected the request: ${errDetails}`);
    }

    let generatedText = '';
    const choices = Array.isArray(data?.choices) ? data.choices : [];
    const choice = choices[0];

    if (choice) {
      // 1. Direct message content
      const content = choice.message?.content;
      if (typeof content === 'string') {
        generatedText = content.trim();
      } else if (Array.isArray(content)) {
        generatedText = content
          .map((part: any) => (typeof part === 'string' ? part : part?.text || ''))
          .join('\n')
          .trim();
      }

      // 2. Fallback to choice.text (legacy completions)
      if (!generatedText && typeof choice.text === 'string') {
        generatedText = choice.text.trim();
      }

      // 3. Fallback to reasoning / reasoning_content (Reasoning models e.g. Nemotron, DeepSeek R1)
      if (!generatedText) {
        const reasoning = choice.message?.reasoning || choice.message?.reasoning_content || choice.reasoning;
        if (typeof reasoning === 'string' && reasoning.trim().length > 0) {
          Logger.info(`Extracted content from ${this.capabilities.name} reasoning output`, {
            provider: this.capabilities.id,
            model,
            reasoningLength: reasoning.length
          });
          const jsonMatch = reasoning.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
          if (jsonMatch && jsonMatch[1]) {
            generatedText = jsonMatch[1].trim();
          } else {
            const firstBrace = reasoning.indexOf('{');
            const lastBrace = reasoning.lastIndexOf('}');
            if (firstBrace !== -1 && lastBrace > firstBrace) {
              generatedText = reasoning.substring(firstBrace, lastBrace + 1).trim();
            } else {
              generatedText = reasoning.trim();
            }
          }
        }
      }

      // 4. Check for refusal
      if (!generatedText && choice.message?.refusal) {
        throw new Error(`${this.capabilities.name} model refused the request: ${choice.message.refusal}`);
      }

      // 5. Check finish_reason
      if (!generatedText && choice.finish_reason === 'length') {
        throw new Error(`${this.capabilities.name} response exceeded token limits (finish_reason: length). Please adjust token limits.`);
      }
      if (!generatedText && choice.finish_reason === 'content_filter') {
        throw new Error(`${this.capabilities.name} response was filtered by content safety filters.`);
      }
    }

    if (!generatedText) {
      Logger.error(`Empty completion received from ${this.capabilities.name}`, {
        provider: this.capabilities.id,
        model,
        choicesLength: choices.length,
        hasChoice: Boolean(choice),
        hasMessage: Boolean(choice?.message),
        finishReason: choice?.finish_reason
      });
      throw new Error(`${this.capabilities.name} rejected the request or returned no content. Check the configured model/provider settings.`);
    }

    return {
      text: generatedText,
      modelUsed: model,
      providerId: this.capabilities.id,
      usage: {
        promptTokens: data?.usage?.prompt_tokens,
        completionTokens: data?.usage?.completion_tokens,
        totalTokens: data?.usage?.total_tokens
      }
    };
  }
}
