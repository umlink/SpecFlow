import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { aiModelLimitSchema } from '../../config/ai-model-limits.js';
import { BusinessError } from '../../common/errors/business-error.js';

export type KeyEnvelope = {
  apiKeyCiphertext: string;
  apiKeyIv: string;
  apiKeyTag: string;
  keyVersion: number;
};

@Injectable()
export class AiRuntime {
  constructor(private readonly config: ConfigService) {}

  private parseJson(value: unknown): unknown {
    if (typeof value !== 'string') return value;
    try {
      const data: unknown = JSON.parse(value);
      return data;
    } catch {
      throw new BusinessError(503, 'AI_CONFIGURATION_INVALID');
    }
  }
  assertOrigin(baseUrl: string): void {
    let url: URL;
    try {
      url = new URL(baseUrl);
    } catch {
      throw new BusinessError(400, 'INVALID_PROVIDER_URL');
    }
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new BusinessError(400, 'INVALID_PROVIDER_URL');
    if (this.config.get<string>('NODE_ENV') === 'production' && url.protocol !== 'https:') {
      throw new BusinessError(400, 'INVALID_PROVIDER_URL');
    }
    const allowed = z
      .array(z.string())
      .safeParse(this.parseJson(this.config.get<unknown>('AI_ALLOWED_ORIGINS') ?? '[]'));
    if (!allowed.success || !allowed.data.includes(url.origin))
      throw new BusinessError(400, 'AI_ORIGIN_NOT_ALLOWED');
  }
  modelLimit(baseUrl: string, model: string) {
    this.assertOrigin(baseUrl);
    const limits = z
      .array(aiModelLimitSchema)
      .safeParse(this.parseJson(this.config.get<unknown>('AI_MODEL_LIMITS_JSON') ?? '[]'));
    if (!limits.success) throw new BusinessError(503, 'AI_CONFIGURATION_INVALID');
    const limit = limits.data.find(
      (item) => item.origin === new URL(baseUrl).origin && item.model === model,
    );
    if (!limit) throw new BusinessError(503, 'MODEL_LIMIT_UNKNOWN');
    return limit;
  }
  encrypt(apiKey: string, tenantId: string, providerId: string): KeyEnvelope {
    const keyVersion = z.coerce
      .number()
      .int()
      .positive()
      .parse(this.config.get<unknown>('AI_ENCRYPTION_KEY_VERSION') ?? 1);
    const key = this.key(keyVersion);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(tenantId + ':' + providerId));
    const encrypted = Buffer.concat([cipher.update(apiKey, 'utf8'), cipher.final()]);
    return {
      apiKeyCiphertext: encrypted.toString('base64'),
      apiKeyIv: iv.toString('base64'),
      apiKeyTag: cipher.getAuthTag().toString('base64'),
      keyVersion,
    };
  }
  decrypt(envelope: KeyEnvelope, tenantId: string, providerId: string): string {
    try {
      const decipher = createDecipheriv(
        'aes-256-gcm',
        this.key(envelope.keyVersion),
        Buffer.from(envelope.apiKeyIv, 'base64'),
      );
      decipher.setAAD(Buffer.from(tenantId + ':' + providerId));
      decipher.setAuthTag(Buffer.from(envelope.apiKeyTag, 'base64'));
      return Buffer.concat([
        decipher.update(Buffer.from(envelope.apiKeyCiphertext, 'base64')),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new BusinessError(503, 'AI_ENCRYPTION_UNAVAILABLE');
    }
  }
  encryptionAvailable(): boolean {
    try {
      this.key(
        z.coerce
          .number()
          .int()
          .positive()
          .parse(this.config.get<unknown>('AI_ENCRYPTION_KEY_VERSION') ?? 1),
      );
      return true;
    } catch {
      return false;
    }
  }
  private key(version: number): Buffer {
    const current = z.coerce
      .number()
      .int()
      .positive()
      .parse(this.config.get<unknown>('AI_ENCRYPTION_KEY_VERSION') ?? 1);
    const previous = z
      .record(z.string(), z.string())
      .safeParse(
        this.parseJson(this.config.get<unknown>('AI_PREVIOUS_ENCRYPTION_KEYS_JSON') ?? '{}'),
      );
    const encoded =
      version === current
        ? this.config.get<unknown>('AI_ENCRYPTION_KEY')
        : previous.success
          ? previous.data[String(version)]
          : undefined;
    if (typeof encoded !== 'string') throw new BusinessError(503, 'AI_ENCRYPTION_UNAVAILABLE');
    const key = Buffer.from(encoded, 'base64');
    if (key.length !== 32 || key.toString('base64') !== encoded)
      throw new BusinessError(503, 'AI_ENCRYPTION_UNAVAILABLE');
    return key;
  }
}
