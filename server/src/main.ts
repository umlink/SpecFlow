import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { validateEnvironment } from './config/environment.js';
import { JobsScheduler } from './modules/jobs/jobs.scheduler.js';
import { setupApp } from './bootstrap/setup-app.js';
import type { Environment } from './config/environment.js';

async function bootstrap(): Promise<void> {
  if (existsSync('.env')) loadEnvFile('.env');
  const earlyConfig = validateEnvironment(process.env);
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      trustProxy: earlyConfig.TRUST_PROXY_CIDRS.length ? earlyConfig.TRUST_PROXY_CIDRS : false,
    }),
    {
      bufferLogs: true,
    },
  );
  await setupApp(app);
  const config = app.get(ConfigService<Environment, true>);
  await app.listen(config.get('PORT', { infer: true }), config.get('HOST', { infer: true }));
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    const deadline = setTimeout(() => process.exit(1), 15000);
    deadline.unref();
    try {
      // Stop accepting HTTP and claiming jobs, then keep Prisma alive until both drain.
      const httpClosed = app.getHttpAdapter().getInstance().close();
      const jobsDrained = await app.get(JobsScheduler).stopAndDrain(10000);
      if (!jobsDrained) process.stderr.write('SpecFlow job drain timed out.\n');
      await httpClosed;
      await app.close();
    } catch {
      process.stderr.write('SpecFlow graceful shutdown failed.\n');
      process.exitCode = 1;
    } finally {
      clearTimeout(deadline);
    }
  };
  process.once('SIGTERM', () => {
    void shutdown();
  });
  process.once('SIGINT', () => {
    void shutdown();
  });
}

bootstrap().catch(() => {
  process.stderr.write('SpecFlow server failed to start. Check configuration and server logs.\n');
  process.exitCode = 1;
});
