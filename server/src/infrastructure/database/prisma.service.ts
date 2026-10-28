import { Injectable } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import type { Environment } from '../../config/environment.js';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(config: ConfigService<Environment, true>) {
    const url = config.get('DATABASE_URL', { infer: true });
    super({
      ...(url ? { datasourceUrl: url } : {}),
      transactionOptions: { maxWait: 200, timeout: 5000, isolationLevel: 'RepeatableRead' },
    });
    // Connect lazily so OpenAPI export and the liveness probe need no database.
    // Use one exported provider; never create a client per request or feature.
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
