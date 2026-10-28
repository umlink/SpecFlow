import { applyDecorators } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
/** Documents the same cookie-write boundary enforced by setupApp's route hook. */
export function CookieWrite() {
  return applyDecorators(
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
