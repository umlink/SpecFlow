import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { providerOf, type DeliveryResult } from './dto/project-webhook.dto.js';

export type WebhookScope = { tenantId: string; projectId: string };

@Injectable()
export class ProjectWebhookClient {
  constructor(private readonly config: ConfigService) {}

  get available() {
    return Boolean(this.config.get<string>('PROJECT_WEBHOOK_KEY'));
  }

  private key() {
    return Buffer.from(this.config.getOrThrow<string>('PROJECT_WEBHOOK_KEY'), 'hex');
  }

  private context(scope: WebhookScope) {
    return Buffer.from((scope.tenantId + ':' + scope.projectId).toLowerCase());
  }

  encrypt(scope: WebhookScope, url: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    cipher.setAAD(this.context(scope));
    const data = Buffer.concat([cipher.update(url, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
  }

  decrypt(scope: WebhookScope, encryptedUrl: string) {
    try {
      const data = Buffer.from(encryptedUrl, 'base64');
      const cipher = createDecipheriv('aes-256-gcm', this.key(), data.subarray(0, 12));
      cipher.setAAD(this.context(scope));
      cipher.setAuthTag(data.subarray(12, 28));
      return cipher.update(data.subarray(28), undefined, 'utf8') + cipher.final('utf8');
    } catch {
      return null;
    }
  }

  async send(url: string | null, text: string, signal?: AbortSignal): Promise<DeliveryResult> {
    if (!url || !this.available) return 'unavailable';
    const provider = providerOf(url);
    if (!provider) return 'unavailable';
    const timeout = AbortSignal.timeout(5000);
    const body =
      provider === 'wecom'
        ? { msgtype: 'text', text: { content: text } }
        : { msg_type: 'text', content: { text } };
    try {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (!response.ok) {
        await response.body?.cancel();
        return response.status >= 500 ? 'unknown' : 'rejected';
      }
      const field = provider === 'wecom' ? 'errcode' : 'code';
      const result = z.record(z.string(), z.unknown()).safeParse(await response.json());
      const code = result.data?.[field];
      if (typeof code !== 'number') return 'unknown';
      return code === 0 ? 'accepted' : 'rejected';
    } catch {
      // A timeout may follow a successful send. Never log provider errors or retry blindly.
      return 'unknown';
    }
  }
}
