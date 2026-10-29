import { applyDecorators } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import { RouteConfig } from '@nestjs/platform-fastify';

declare module 'fastify' {
  interface FastifyContextConfig {
    cookieWrite?: boolean;
  }
}

/** Declare documentation and runtime protection together, including route rate limits. */
export function CookieWrite(options: { rateLimit?: { max: number; timeWindow: number } } = {}) {
  return applyDecorators(
    RouteConfig({ ...options, cookieWrite: true }),
    ApiHeader({
      name: 'X-CSRF-Token',
      required: true,
      schema: { type: 'string' },
      description:
        'Obtain from GET /api/auth/csrf and send with the matching aiflow_csrf cookie. This is required even when no access token is needed.',
    }),
    ApiHeader({
      name: 'Origin',
      required: true,
      schema: { type: 'string', format: 'uri' },
      description:
        'Must equal the configured APP_ORIGIN. Browsers supply this header automatically; do not substitute a caller-controlled tenant origin.',
    }),
  );
}
