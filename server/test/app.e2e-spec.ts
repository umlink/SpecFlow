import { installEnvelopePayloadReader } from './support/envelope.js';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../src/app.module.js';
import { createOpenApiDocument } from '../src/bootstrap/openapi.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { problemSchema } from '../src/common/dto/problem.dto.js';
import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { healthResponseSchema } from '../src/modules/health/dto/health.dto.js';

describe('Fastify and generated contract', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
      logger: false,
    });
    await setupApp(app);

    installEnvelopePayloadReader(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves process liveness without claiming database readiness', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/health/live' });
    expect(response.statusCode).toBe(200);
    expect(healthResponseSchema.parse(response.json<unknown>())).toEqual({ status: 'ok' });
  });

  it('rejects undeclared query fields with the error envelope', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/health/live?extra=secret' });
    expect(response.statusCode).toBe(400);
    expect(response.headers['content-type']).toContain('application/json');
    const problem = problemSchema.parse(response.json<unknown>());
    expect(problem.code).toBe(errorCodeNumbers.FIELD_VALIDATION);
    expect(problem.requestId).not.toBe('');
    expect(response.body).not.toContain('secret');
  });

  it('returns an actual 404 for unknown routes', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/health/not-implemented' });
    expect(response.statusCode).toBe(404);
    expect(problemSchema.parse(response.json<unknown>()).code).toBe(errorCodeNumbers.NOT_FOUND);
  });

  it('exports the real path, operation and response schema as OpenAPI 3.1', () => {
    const document = createOpenApiDocument(app);
    expect(document.openapi).toBe('3.1.0');
    for (const path of [
      '/api/auth/register',
      '/api/auth/login',
      '/api/auth/refresh',
      '/api/auth/logout',
      '/api/auth/change-password',
      '/api/auth/password-resets/complete',
    ]) {
      const parameters = document.paths[path]?.post?.parameters ?? [];
      expect(parameters).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ in: 'header', name: 'X-CSRF-Token', required: true }),
          expect.objectContaining({ in: 'header', name: 'Origin', required: true }),
        ]),
      );
    }
    expect(document.paths['/api/auth/refresh']?.post?.security).toEqual([{ refreshCookie: [] }]);
    expect(document.components?.securitySchemes?.refreshCookie).toMatchObject({
      type: 'apiKey',
      in: 'cookie',
      name: 'aiflow_refresh',
    });

    expect(document.paths['/api/health/live']?.get?.operationId).toBe('getLiveness');
    expect(document.paths['/api/health/live']?.get?.responses).toHaveProperty('400');
    expect(document.paths['/api/health/live']?.get?.responses).toHaveProperty('200');
    expect(document.paths['/api/health/live']?.get?.responses['200']).toMatchObject({
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              status: { type: 'string', enum: ['ok'] },
            },
          },
        },
      },
    });
    expect(document.paths['/api/health/live']?.get?.responses['400']).toHaveProperty(
      'content.application/json',
    );
  });
});
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
