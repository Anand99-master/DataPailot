import { GoogleGenAI } from '@google/genai';
import { AiProviderService } from './AiProviderService';

export function getGeminiClient(): GoogleGenAI | null {
  if (process.env.SKIP_LIVE_GEMINI === 'true' || process.env.GEMINI_QUOTA_EXCEEDED === 'true') {
    return null;
  }
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });
}

export function isGeminiConfigured(): boolean {
  if (process.env.SKIP_LIVE_GEMINI === 'true' || process.env.GEMINI_QUOTA_EXCEEDED === 'true') {
    return false;
  }
  return AiProviderService.isConfigured();
}

export const GEMINI_MODEL = 'gemini-3.8-flash';
export const GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

export async function generateContentWithFallback(
  params: {
    contents: string | any[];
    config?: any;
    model?: string;
    timeoutMs?: number;
    isComplex?: boolean;
  }
) {
  const currentProvider = AiProviderService.getSanitizedConfig().providerId;
  if (currentProvider === 'gemini' && (process.env.SKIP_LIVE_GEMINI === 'true' || process.env.GEMINI_QUOTA_EXCEEDED === 'true')) {
    throw new Error('SKIPPED - Gemini quota unavailable');
  }

  const response = await AiProviderService.generateContent({
    contents: params.contents,
    temperature: params.config?.temperature,
    responseMimeType: params.config?.responseMimeType,
    systemInstruction: params.config?.systemInstruction,
    model: params.model,
    timeoutMs: params.timeoutMs,
    isComplex: params.isComplex
  });

  return {
    text: response.text,
    modelUsed: response.modelUsed
  };
}

