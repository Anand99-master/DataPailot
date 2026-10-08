import { GoogleGenAI } from '@google/genai';
import { AiProviderService } from './AiProviderService';

export function getGeminiClient(): GoogleGenAI | null {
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
  return AiProviderService.isConfigured();
}

export const GEMINI_MODEL = 'gemini-3.8-flash';
export const GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

export async function generateContentWithFallback(
  params: {
    contents: string | any[];
    config?: any;
    model?: string;
  }
) {
  try {
    const response = await AiProviderService.generateContent({
      contents: params.contents,
      temperature: params.config?.temperature,
      responseMimeType: params.config?.responseMimeType,
      systemInstruction: params.config?.systemInstruction,
      model: params.model
    });

    return {
      text: response.text,
      modelUsed: response.modelUsed
    };
  } catch (err: any) {
    const errStr = String(err?.message || err || '');
    const isRetryable =
      errStr.includes('504') ||
      errStr.includes('DEADLINE_EXCEEDED') ||
      errStr.includes('503') ||
      errStr.includes('UNAVAILABLE') ||
      errStr.includes('429') ||
      errStr.includes('RESOURCE_EXHAUSTED') ||
      errStr.includes('quota');

    if (isRetryable && params.model !== GEMINI_FALLBACK_MODEL) {
      try {
        const fallbackRes = await AiProviderService.generateContent({
          contents: params.contents,
          temperature: params.config?.temperature,
          responseMimeType: params.config?.responseMimeType,
          systemInstruction: params.config?.systemInstruction,
          model: GEMINI_FALLBACK_MODEL
        });

        return {
          text: fallbackRes.text,
          modelUsed: fallbackRes.modelUsed
        };
      } catch {}
    }

    throw err;
  }
}

