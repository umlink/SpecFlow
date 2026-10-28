import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';

export function setupApp(app: NestFastifyApplication): void {
  app.setGlobalPrefix('api');
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  // Browser requests use the same-origin Vite/Nginx proxy; no wildcard CORS.
}
