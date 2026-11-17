import { REFRESH_COOKIE_NAME } from '../modules/identity/auth.constants.js';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { z } from 'zod';
import { problemSchema } from '../common/dto/problem.dto.js';

export function createOpenApiDocument(app: NestFastifyApplication) {
  const config = new DocumentBuilder()
    .setTitle('SpecFlow API')
    .setDescription('SpecFlow v1 API; only implemented controller operations are exported.')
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
  const problemDocumentSchema = z.toJSONSchema(problemSchema, { target: 'openapi-3.0' });
  const document = SwaggerModule.createDocument(app, config, {
    // Preserve the Zod source for all error responses, including health routes.
    // The converter normalizes these schemas through the same Swagger path as before.
    standardSchemaConverter: (schema) =>
      schema === problemSchema
        ? {
            schema: { $ref: '#/components/schemas/Problem' },
            components: { Problem: problemDocumentSchema },
          }
        : undefined,
  });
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
