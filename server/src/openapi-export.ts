import { ConfigService } from '@nestjs/config';
import 'reflect-metadata';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { createOpenApiDocument } from './bootstrap/openapi.js';
import { setupApp } from './bootstrap/setup-app.js';

async function exportOpenApi(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
    logger: false,
  });
  try {
    // Contract export must never start background DB/cloud work.
    app.get(ConfigService).set('NODE_ENV', 'test');
    await setupApp(app);
    await app.init();
    await writeFile(
      resolve('openapi.json'),
      JSON.stringify(createOpenApiDocument(app), null, 2) + '\n',
    );
  } finally {
    await app.close();
  }
}

exportOpenApi().catch(() => {
  process.stderr.write('OpenAPI export failed. Check server configuration and schemas.\n');
  process.exitCode = 1;
});
