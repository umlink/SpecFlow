import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import cookie from '@fastify/cookie';
import csrf from '@fastify/csrf-protection';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import helmet from '@fastify/helmet';
import type { Environment } from '../config/environment.js';
import { BusinessError } from '../common/errors/business-error.js';

const cookieWrites = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/auth/change-password',
  '/api/auth/password-resets/complete',
]);

export async function setupApp(app: NestFastifyApplication): Promise<void> {
  app.setGlobalPrefix('api');
  app.useLogger(app.get(Logger));
  const config = app.get(ConfigService<Environment, true>);
  const secret = config.get('CSRF_SECRET', { infer: true });
  const secure = config.get('NODE_ENV') === 'production';
  await app.register(cookie, { ...(secret ? { secret } : {}) });
  await app.register(helmet);
  await app.register(multipart, {
    limits: { fileSize: 20 * 1024 * 1024, files: 1, fields: 0, parts: 1 },
  });
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => new BusinessError(429, 'RATE_LIMITED'),
  });
  await app.register(csrf, {
    cookieKey: 'aiflow_csrf',
    cookieOpts: {
      path: '/api/auth',
      sameSite: 'strict',
      httpOnly: true,
      secure,
      signed: Boolean(secret),
    },
    getToken: (request) =>
      typeof request.headers['x-csrf-token'] === 'string'
        ? request.headers['x-csrf-token']
        : undefined,
  });
  const instance = app.getHttpAdapter().getInstance();
  instance.addHook('onRequest', (request, reply, done) => {
    if (request.method !== 'POST' || !cookieWrites.has(request.routeOptions.url ?? '')) {
      done();
      return;
    }
    if (!secret) {
      done(new BusinessError(503, 'DEPENDENCY_UNAVAILABLE'));
      return;
    }
    if (request.headers.origin !== config.get('APP_ORIGIN', { infer: true })) {
      done(new BusinessError(403, 'FORBIDDEN', 'Invalid request origin.'));
      return;
    }
    instance.csrfProtection(request, reply, done);
  });
  // Same-origin Vite/Nginx proxy; never reflect arbitrary origins or trust forwarded IPs.
}
