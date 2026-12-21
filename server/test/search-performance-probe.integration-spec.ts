import { installEnvelopePayloadReader } from './support/envelope.js';
import { expect, it } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { PrismaClient } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { PrismaService } from '../src/infrastructure/database/prisma.service.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import {
  searchResponseSchema,
  searchTypeSchema,
} from '../src/modules/insights/dto/workbench-search.dto.js';

const evidence = new URL('../../docs/temp/performance/', import.meta.url);

// Read-only opt-in measurements against the already seeded synthetic capacity tenant.
it.skipIf(process.env.KRFLOW_SEARCH_PERF !== '1')(
  'measures literal, fulltext and business code search on the retained capacity fixture',
  async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !/^\/krflow_test(?:_[a-z0-9]+)?$/.test(new URL(url).pathname))
      throw new Error('A dedicated test database is required.');
    const label = process.env.KRFLOW_SEARCH_LABEL ?? 'before';
    const samples = z.coerce
      .number()
      .int()
      .min(1)
      .max(20)
      .parse(process.env.KRFLOW_SEARCH_SAMPLES ?? 10);
    const type = searchTypeSchema.optional().parse(process.env.KRFLOW_SEARCH_TYPE);
    if (!/^[a-z-]+$/.test(label)) throw new Error('Invalid performance label.');
    const input: unknown = JSON.parse(
      await readFile(new URL('performance-baseline.json', evidence), 'utf8'),
    );
    const { tenantId } = z.object({ tenantId: z.uuid() }).parse(input);
    const db = new PrismaClient({
      datasourceUrl: url,
      log: [{ level: 'query', emit: 'event' }],
      transactionOptions: { maxWait: 200, timeout: 5000 },
    });
    const events: Prisma.QueryEvent[] = [];
    db.$on('query', (event) => {
      events.push(event);
    });
    let app: NestFastifyApplication | undefined;
    try {
      const tenant = await db.tenants.findUniqueOrThrow({
        where: { id: tenantId },
        select: { ownerUserId: true },
      });
      const user = await db.users.findUniqueOrThrow({
        where: { id: tenant.ownerUserId ?? '' },
        select: { id: true, tokenVersion: true, platformRole: true },
      });
      const session = await db.refreshTokens.findFirstOrThrow({
        where: {
          userId: user.id,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          userTokenVersion: user.tokenVersion,
        },
        select: { familyId: true },
      });
      const taskCount = await db.tasks.count({ where: { tenantId } });
      expect(taskCount).toBe(200000);
      const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PrismaService)
        .useValue(db)
        .compile();
      app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
        logger: false,
      });
      await setupApp(app);

      installEnvelopePayloadReader(app);
      await app.init();
      await app.getHttpAdapter().getInstance().ready();
      const token = await app.get(AuthService).issueAccess(
        {
          userId: user.id,
          sessionId: session.familyId,
          tokenVersion: user.tokenVersion,
          tenantId,
          platformRole: user.platformRole,
        },
        tenantId,
      );
      const results: {
        q: string;
        samplesMs: number[];
        statuses: number[];
        totals: number[];
        nextPageSize: number | null;
        p95Ms: number;
        queries: { sql: string; params: string; durationMs: number }[];
        plans: { sql: string; rows: unknown }[];
      }[] = [];
      const { code } = await db.tasks.findFirstOrThrow({
        where: { tenantId },
        select: { code: true },
        orderBy: { id: 'asc' },
      });
      for (const q of ['检', '%_', '性能', code, '不存在的合成词条']) {
        const samplesMs: number[] = [],
          statuses: number[] = [],
          totals: number[] = [];
        let queries: Prisma.QueryEvent[] = [];
        let firstPage: z.infer<typeof searchResponseSchema> | undefined;
        const url = `/api/tenants/${tenantId}/search?q=${encodeURIComponent(q)}&limit=20${type ? '&type=' + type : ''}`;
        for (let index = 0; index < samples; index++) {
          events.length = 0;
          const start = performance.now();
          const response = await app.inject({
            method: 'GET',
            url,
            headers: { authorization: 'Bearer ' + token.accessToken },
          });
          samplesMs.push(performance.now() - start);
          statuses.push(response.statusCode);
          if (response.statusCode === 200) {
            const page = searchResponseSchema.parse(response.json<unknown>());
            totals.push(page.total);
            firstPage ??= page;
            expect(page.items).toEqual(firstPage.items);
            expect(page.items).toHaveLength(Math.min(20, page.total));
            if (type) expect(page.items.every((item) => item.type === type)).toBe(true);
            if (q === code) {
              expect(page.mode).toBe('code');
              expect(page.total).toBe(!type || type === 'task' ? 1 : 0);
            }
          }
          if (index === samples - 1)
            queries = events.filter((event) => event.query.includes('MAX_EXECUTION_TIME'));
        }
        let nextPageSize: number | null = null;
        if (firstPage?.pageInfo.nextCursor) {
          const next = await app.inject({
            method: 'GET',
            url: url + '&cursor=' + encodeURIComponent(firstPage.pageInfo.nextCursor),
            headers: { authorization: 'Bearer ' + token.accessToken },
          });
          expect(next.statusCode).toBe(200);
          const page = searchResponseSchema.parse(next.json<unknown>());
          expect(page.total).toBe(firstPage.total);
          const seen = new Set(firstPage.items.map((item) => item.type + item.id));
          expect(page.items.every((item) => !seen.has(item.type + item.id))).toBe(true);
          nextPageSize = page.items.length;
          expect(nextPageSize).toBe(Math.min(20, firstPage.total - 20));
        }
        const plans: { sql: string; rows: unknown }[] = [];
        for (const event of queries) {
          const parameters = z
            .array(z.union([z.string(), z.number(), z.boolean(), z.null()]))
            .parse(JSON.parse(event.params) as unknown);
          try {
            const rows: unknown = await db.$queryRawUnsafe(
              'EXPLAIN ANALYZE ' + event.query,
              ...parameters,
            );
            plans.push({ sql: event.query, rows });
          } catch {
            const rows: unknown = await db.$queryRawUnsafe(
              'EXPLAIN FORMAT=JSON ' + event.query,
              ...parameters,
            );
            plans.push({ sql: event.query, rows });
          }
        }
        const sorted = [...samplesMs].sort((a, b) => a - b);
        results.push({
          q,
          samplesMs,
          statuses,
          totals,
          nextPageSize,
          p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0,
          queries: queries.map((event) => ({
            sql: event.query,
            params: event.params,
            durationMs: event.duration,
          })),
          plans,
        });
      }
      await writeFile(
        new URL(`search-performance-${label}.json`, evidence),
        JSON.stringify(
          {
            recordedAt: new Date().toISOString(),
            scope:
              'One retained synthetic tenant; warm/observational shared MySQL, no new seed or cleanup',
            tenantId,
            taskCount,
            type: type ?? null,
            results,
          },
          (_key, value: unknown) => (typeof value === 'bigint' ? value.toString() : value),
          2,
        ) + '\n',
      );
      for (const result of results) {
        expect(result.statuses).toEqual(Array(samples).fill(200));
        expect(new Set(result.totals).size).toBe(1);
        expect(result.plans.length).toBeGreaterThan(0);
      }
      process.stdout.write(
        JSON.stringify(
          results.map(({ q, p95Ms, queries }) => ({
            q,
            p95Ms,
            queryMs: queries.map((query) => query.durationMs),
          })),
        ) + '\n',
      );
    } finally {
      await app?.close();
      await db.$disconnect();
    }
  },
  180000,
);
