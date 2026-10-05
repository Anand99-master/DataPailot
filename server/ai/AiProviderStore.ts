import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Logger } from '../utils/logger';

export interface EncryptedPayload {
  iv: string;
  authTag: string;
  ciphertext: string;
}

export interface StoredAiProviderConfigRecord {
  providerId: 'gemini' | 'openai' | 'ollama' | 'openrouter' | 'groq' | 'openai_compatible';
  model: string;
  baseUrl?: string;
  encryptedApiKey?: EncryptedPayload;
  updatedAt: string;
}

export interface SaveAiProviderInput {
  providerId: 'gemini' | 'openai' | 'ollama' | 'openrouter' | 'groq' | 'openai_compatible';
  model: string;
  apiKey?: string;
  baseUrl?: string;
}

export interface SanitizedAiProviderConfig {
  providerId: 'gemini' | 'openai' | 'ollama' | 'openrouter' | 'groq' | 'openai_compatible';
  providerName: string;
  model: string;
  baseUrl?: string;
  hasApiKey: boolean;
  requiresApiKey: boolean;
  supportsBaseUrl: boolean;
  isConfigured: boolean;
  updatedAt?: string;
}

export class AiProviderStore {
  private static instance: AiProviderStore;
  private storagePath: string;
  private encryptionKey: Buffer;
  private currentConfig: StoredAiProviderConfigRecord | null = null;

  private constructor() {
    const dataDir = path.join(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      try {
        fs.mkdirSync(dataDir, { recursive: true });
      } catch {}
    }
    this.storagePath = path.join(dataDir, 'ai_provider_config.json');

    // 256-bit encryption key derived securely
    const secretSeed = process.env.DATAPILOT_ENCRYPTION_SECRET || 'datapilot_secure_master_credential_key_v1';
    this.encryptionKey = crypto.createHash('sha256').update(secretSeed).digest();

    this.loadFromFile();
  }

  public static getInstance(): AiProviderStore {
    if (!AiProviderStore.instance) {
      AiProviderStore.instance = new AiProviderStore();
    }
    return AiProviderStore.instance;
  }

  private encrypt(text: string): EncryptedPayload {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag().toString('hex');
    return {
      iv: iv.toString('hex'),
      authTag,
      ciphertext: encrypted
    };
  }

  private decrypt(payload: EncryptedPayload): string | undefined {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.encryptionKey, Buffer.from(payload.iv, 'hex'));
      decipher.setAuthTag(Buffer.from(payload.authTag, 'hex'));
      let decrypted = decipher.update(payload.ciphertext, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      return decrypted;
    } catch (err) {
      Logger.error('Failed to decrypt AI Provider API key payload', err);
      return undefined;
    }
  }

  private loadFromFile(): void {
    if (fs.existsSync(this.storagePath)) {
      try {
        const raw = fs.readFileSync(this.storagePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && parsed.providerId && parsed.model) {
          this.currentConfig = parsed;
        }
      } catch (e) {
        Logger.error('Failed to load AI Provider config file, falling back to default', e);
      }
    }
  }

  private saveToFile(): void {
    try {
      if (this.currentConfig) {
        fs.writeFileSync(this.storagePath, JSON.stringify(this.currentConfig, null, 2), 'utf8');
      }
    } catch (e) {
      Logger.error('Failed to save AI Provider config file', e);
    }
  }

  public getRawConfig(): { providerId: string; model: string; apiKey?: string; baseUrl?: string; updatedAt?: string } {
    if (!this.currentConfig) {
      // Default to Gemini
      const envKey = process.env.GEMINI_API_KEY?.trim();
      return {
        providerId: 'gemini',
        model: 'gemini-3.8-flash',
        apiKey: envKey,
        baseUrl: ''
      };
    }

    let apiKey: string | undefined;
    if (this.currentConfig.encryptedApiKey) {
      apiKey = this.decrypt(this.currentConfig.encryptedApiKey);
    } else if (this.currentConfig.providerId === 'gemini') {
      apiKey = process.env.GEMINI_API_KEY?.trim();
    }

    return {
      providerId: this.currentConfig.providerId,
      model: this.currentConfig.model,
      baseUrl: this.currentConfig.baseUrl,
      apiKey,
      updatedAt: this.currentConfig.updatedAt
    };
  }

  public saveConfig(input: SaveAiProviderInput): void {
    const now = new Date().toISOString();
    const isSameProvider = this.currentConfig?.providerId === input.providerId;
    let encryptedApiKey = isSameProvider ? this.currentConfig?.encryptedApiKey : undefined;

    // If new non-empty API key provided, encrypt it
    if (input.apiKey !== undefined && input.apiKey !== null && input.apiKey.trim().length > 0) {
      encryptedApiKey = this.encrypt(input.apiKey.trim());
    } else if (input.apiKey === '') {
      // Explicit clear requested
      encryptedApiKey = undefined;
    }

    this.currentConfig = {
      providerId: input.providerId,
      model: input.model.trim(),
      baseUrl: input.baseUrl ? input.baseUrl.trim() : undefined,
      encryptedApiKey,
      updatedAt: now
    };

    this.saveToFile();
  }
}
