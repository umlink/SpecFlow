import { REFRESH_COOKIE_NAME } from '../modules/identity/auth.constants.js';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

export function createOpenApiDocument(app: NestFastifyApplication) {
  const config = new DocumentBuilder()
    .setTitle('AIFlow API')
    .setDescription('AIFlow v1 API; only implemented controller operations are exported.')
    .addBearerAuth()
    .addCookieAuth(
      REFRESH_COOKIE_NAME,
      {
        type: 'apiKey',
        in: 'cookie',
        description:
          'HttpOnly refresh cookie managed by login/refresh; send with same-origin credentials. Access tokens do not replace this cookie.',
      },
      'refreshCookie',
    )
    .setVersion('0.1.0')
    .setOpenAPIVersion('3.1.0')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  const rawPaths = new Set(['/api/health/live', '/api/health/ready']);
  for (const [path, item] of Object.entries(document.paths)) {
    if (!item || rawPaths.has(path)) continue;
    for (const method of ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'] as const) {
      const operation = item[method];
      if (!operation) continue;
      for (const [status, response] of Object.entries(operation.responses)) {
        const numeric = Number(status);
        if (!(numeric >= 200 && numeric < 300) || numeric === 204 || !response) continue;
        if ('$ref' in response) continue;
        const json = response.content?.['application/json'];
        if (!json?.schema) continue;
        const payload = json.schema;
        json.schema = {
          type: 'object',
          required: ['code', 'data', 'message', 'success', 'requestId'],
          properties: {
            code: { type: 'integer', enum: [0] },
            data: payload,
            message: { type: 'string' },
            success: { type: 'boolean', enum: [true] },
            requestId: { type: 'string' },
          },
        };
      }
    }
  }
  return document;
}
