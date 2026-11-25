import { CSRF_COOKIE_NAME, AUTH_COOKIE_PATH } from '../modules/identity/auth.constants.js';
import { MAX_FILE_BYTES } from '../modules/attachments/attachment-limits.js';
import { commonErrorCodes } from '../common/errors/error-codes.js';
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

export async function setupApp(app: NestFastifyApplication): Promise<void> {
  app.setGlobalPrefix('api');
  app.useLogger(app.get(Logger));
  const config = app.get(ConfigService<Environment, true>);
  const secret = config.get('CSRF_SECRET', { infer: true });
  const secure = new URL(config.get('APP_ORIGIN', { infer: true })).protocol === 'https:';
  await app.register(cookie, { ...(secret ? { secret } : {}) });
  await app.register(helmet, {
    strictTransportSecurity: false,
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
  });
  await app.register(multipart, {
    limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 0, parts: 1 },
  });
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => new BusinessError(429, commonErrorCodes.RATE_LIMITED),
  });
  await app.register(csrf, {
    cookieKey: CSRF_COOKIE_NAME,
    cookieOpts: {
      path: AUTH_COOKIE_PATH,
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
    if (!request.routeOptions.config.cookieWrite) {
      done();
      return;
    }
    if (!secret) {
      done(new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE));
      return;
    }
    if (request.headers.origin !== config.get('APP_ORIGIN', { infer: true })) {
      done(new BusinessError(403, commonErrorCodes.FORBIDDEN, 'Invalid request origin.'));
      return;
    }
    instance.csrfProtection(request, reply, done);
  });
  // Same-origin Vite/Nginx proxy; never reflect arbitrary origins or trust forwarded IPs.
}
