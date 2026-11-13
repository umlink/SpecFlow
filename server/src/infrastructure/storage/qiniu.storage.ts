import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream } from 'node:fs';
import { get } from 'node:https';
import type { Readable } from 'node:stream';
import qiniu from 'qiniu';
import { z } from 'zod';
import type { Environment } from '../../config/environment.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { StorageProvider } from './storage.provider.js';

@Injectable()
export class QiniuStorage extends StorageProvider {
  constructor(private readonly config: ConfigService<Environment, true>) {
    super();
    // SDK RPCs otherwise default to ten minutes. Do not release capacity while a call runs.
    qiniu.conf.RPC_TIMEOUT = 20_000;
  }

  configured() {
    return (
      [
        'QINIU_ACCESS_KEY',
        'QINIU_SECRET_KEY',
        'QINIU_BUCKET',
        'QINIU_REGION',
        'QINIU_PRIVATE_DOMAIN',
      ] as const
    ).every((key) => Boolean(this.config.get(key)));
  }

  private client() {
    const ak = this.config.get('QINIU_ACCESS_KEY', { infer: true });
    const sk = this.config.get('QINIU_SECRET_KEY', { infer: true });
    const bucket = this.config.get('QINIU_BUCKET', { infer: true });
    const region = this.config.get('QINIU_REGION', { infer: true });
    const domain = this.config.get('QINIU_PRIVATE_DOMAIN', { infer: true });
    if (!ak || !sk || !bucket || !region || !domain)
      throw new BusinessError(503, 'STORAGE_NOT_CONFIGURED');
    const mac = new qiniu.auth.digest.Mac(ak, sk);
    const regions = qiniu.httpc.Region.fromRegionId(region);
    const configuration = new qiniu.conf.Config({
      useHttpsDomain: true,
      regionsProvider: regions,
    });
    return {
      mac,
      bucket,
      domain,
      regions,
      configuration,
      manager: new qiniu.rs.BucketManager(mac, configuration),
    };
  }

  async upload(key: string, path: string, mime: string, signal: AbortSignal) {
    const { mac, bucket, configuration } = this.client();
    signal.throwIfAborted();
    const input = createReadStream(path, { signal });
    try {
      const token = new qiniu.rs.PutPolicy({ scope: bucket + ':' + key, expires: 120 }).uploadToken(
        mac,
      );
      // putStream uses a non-retryable source; putFile can silently retry an upload.
      const result = await new qiniu.form_up.FormUploader(configuration).putStream(
        token,
        key,
        input,
        new qiniu.form_up.PutExtra(undefined, undefined, mime),
      );
      signal.throwIfAborted();
      if (!result.ok()) throw new Error('Upload rejected');
    } catch {
      throw new BusinessError(503, 'STORAGE_UNAVAILABLE');
    } finally {
      input.destroy();
    }
  }

  async read(key: string, signal: AbortSignal): Promise<Readable> {
    const { manager, domain } = this.client();
    const url = manager.privateDownloadUrl(domain, key, Math.floor(Date.now() / 1000) + 60);
    return new Promise((resolve, reject) => {
      const request = get(url, { signal }, (response) => {
        // Cover the brief handoff while business scope is rechecked before Fastify
        // attaches its stream consumer. A transport error must not be unhandled.
        response.once('error', () => {});
        if (response.statusCode !== 200) {
          response.destroy();
          // A signed download can conclusively distinguish a removed object from
          // transport/auth/provider failures. Historical source consumers may
          // continue with their remaining material only for this case.
          reject(
            response.statusCode === 404
              ? new BusinessError(404, 'ATTACHMENT_UNAVAILABLE')
              : new BusinessError(503, 'STORAGE_UNAVAILABLE'),
          );
          return;
        }
        response.setTimeout(30_000, () => response.destroy(new Error('Read timeout')));
        resolve(response);
      });
      request.setTimeout(30_000, () => request.destroy(new Error('Read timeout')));
      request.once('error', () => reject(new BusinessError(503, 'STORAGE_UNAVAILABLE')));
    });
  }

  async delete(key: string, signal: AbortSignal) {
    const { mac, regions, bucket } = this.client();
    signal.throwIfAborted();
    try {
      const endpoint = regions.services[qiniu.httpc.SERVICE_NAME.RS]?.[0];
      if (!endpoint) throw new Error('Storage region unavailable');
      const url = endpoint.getValue({ scheme: 'https' }) + qiniu.rs.deleteOp(bucket, key);
      // The SDK BucketManager silently retries endpoints without a configured timeout.
      // Its public signed RPC is a single bounded call; durable JobsService owns retries.
      await new Promise<void>((resolve, reject) => {
        qiniu.rpc.postWithOptions(
          url,
          null,
          { mac, headers: {} },
          (error: unknown, _body: unknown, response: unknown) => {
            const result = z.object({ statusCode: z.number() }).safeParse(response);
            if (
              !error &&
              result.success &&
              ((result.data.statusCode >= 200 && result.data.statusCode < 300) ||
                result.data.statusCode === 612)
            )
              resolve();
            else reject(new Error('Delete rejected'));
          },
        );
      });
      signal.throwIfAborted();
    } catch {
      throw new BusinessError(503, 'STORAGE_UNAVAILABLE');
    }
  }
}
