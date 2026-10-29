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
  // Swagger's Standard Schema response converter defaults to JSON. Error bodies
  // use the same schema but the Problem Details media type emitted by our filter.
  for (const path of Object.values(document.paths)) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'] as const) {
      const operation = path[method];
      if (!operation) continue;
      for (const [status, response] of Object.entries(operation.responses)) {
        if (!response || Number(status) < 400 || Number(status) > 599 || '$ref' in response)
          continue;
        const json = response.content?.['application/json'];
        if (json && response.content) {
          response.content['application/problem+json'] = json;
          delete response.content['application/json'];
        }
      }
    }
  }
  return document;
}
