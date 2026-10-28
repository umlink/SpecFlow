import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../dist/app.module.js';
import { RecoveryService } from '../dist/modules/recovery/recovery.service.js';

const operation = process.argv[2];
if (!['init', 'recover'].includes(operation)) {
  console.error('Use platform-admin.mjs init|recover; credentials are read only from environment.');
  process.exitCode = 1;
} else {
  let app;
  try {
    app = await NestFactory.createApplicationContext(AppModule, {
      logger: false,
      abortOnError: false,
    });
    const recovery = app.get(RecoveryService);
    const result =
      operation === 'init'
        ? await recovery.initializePlatform({
            email: process.env.PLATFORM_ADMIN_EMAIL,
            username: process.env.PLATFORM_ADMIN_USERNAME,
            password: process.env.PLATFORM_ADMIN_PASSWORD,
          })
        : await recovery.recoverPlatform({
            email: process.env.PLATFORM_ADMIN_EMAIL,
            password: process.env.PLATFORM_ADMIN_PASSWORD,
            verifiedReason: process.env.PLATFORM_ADMIN_RECOVERY_REASON,
          });
    console.log(JSON.stringify(result));
  } catch (error) {
    // Do not echo validation input or Prisma messages: either can contain secrets.
    const code = error instanceof Error ? error.name : 'UnknownError';
    console.error(JSON.stringify({ operation, ok: false, code }));
    process.exitCode = 1;
  } finally {
    await app?.close();
  }
}
