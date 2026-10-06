import {
  IAiProviderAdapter,
  AiProviderCapabilities,
  AiGenerationParams,
  AiGenerationResponse,
  AiModelInfo,
  AiProviderRuntimeConfig
} from './IAiProviderAdapter';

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
        signal: AbortSignal.timeout(3000)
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
        signal: AbortSignal.timeout(3000)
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
      temperature: params.temperature ?? 0.1
    };

    if (params.responseMimeType === 'application/json') {
      requestBody.response_format = { type: 'json_object' };
    }

    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this.getHeaders(config),
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(4000)
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      let jsonErr: any;
      try { jsonErr = JSON.parse(errBody); } catch {}
      const errMsg = jsonErr?.error?.message || errBody || response.statusText;

      if (response.status === 401) {
        throw new Error(`Invalid API key for ${this.capabilities.name}. Please verify key in AI Provider Settings.`);
      }
      if (response.status === 404) {
        throw new Error(`Model '${model}' not found or unsupported by ${this.capabilities.name}.`);
      }
      if (response.status === 429) {
        throw new Error(`Rate limit or quota exceeded for ${this.capabilities.name}. Please try again later.`);
      }

      throw new Error(`${this.capabilities.name} API error (${response.status}): ${errMsg.substring(0, 300)}`);
    }

    const data = await response.json() as any;
    const choice = data?.choices?.[0];
    const generatedText = choice?.message?.content || choice?.text || '';

    if (!generatedText) {
      throw new Error(`No response content generated by ${this.capabilities.name}.`);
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
