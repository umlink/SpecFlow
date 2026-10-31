import { ConfigService } from '@nestjs/config';
import 'reflect-metadata';
import { readFile, writeFile } from 'node:fs/promises';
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
    const document = JSON.stringify(createOpenApiDocument(app), null, 2) + '\n';
    if (process.argv.includes('--check')) {
      if ((await readFile(resolve('openapi.json'), 'utf8')) !== document)
        throw new Error('OpenAPI snapshot differs from source. Run openapi:export.');
    } else {
      await writeFile(resolve('openapi.json'), document);
    }
  } finally {
    await app.close();
  }
}

exportOpenApi().catch(() => {
  process.stderr.write(
    'OpenAPI export/check failed. Check configuration, schemas and snapshot freshness.\n',
  );
  process.exitCode = 1;
});
