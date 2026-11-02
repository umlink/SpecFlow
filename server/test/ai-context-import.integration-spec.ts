import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { newId } from '../src/common/utils/id.js';
import { AiRuntime } from '../src/infrastructure/ai/ai-runtime.js';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';

let f: ScopedFixture;
let directory: string;
beforeAll(async () => {
  f = await scopedFixture();
  directory = await mkdtemp(join(tmpdir(), 'aiflow-context-import-test-'));
});
afterAll(async () => {
  await f?.cleanup();
  if (directory) await rm(directory, { recursive: true });
});
it('previews, fills only matching empty contexts, preserves outputs and is idempotent', async () => {
  f.app.get(ConfigService).set('AI_ENCRYPTION_KEY', randomBytes(32).toString('base64'));
  const providerId = newId();
  await f.db.aiProviders.create({
    data: {
      id: providerId,
      tenantId: f.tenantId,
      name: 'Import fixture',
      baseUrl: 'https://import.test/v1',
      ...f.app.get(AiRuntime).encrypt('test-only', f.tenantId, providerId),
    },
  });
  await f.db.aiFeatureConfigs.createMany({
    data: [
      {
        id: newId(),
        tenantId: f.tenantId,
        feature: 'breakdown',
        providerId,
        model: 'import-model',
        maxOutputTokens: 4096,
      },
      {
        id: newId(),
        tenantId: f.tenantId,
        feature: 'weekly_report',
        providerId,
        model: 'other-model',
      },
      {
        id: newId(),
        tenantId: f.tenantId,
        feature: 'risk_advice',
        providerId,
        model: 'tiny-model',
      },
      {
        id: newId(),
        tenantId: f.tenantId,
        feature: 'requirement_analysis',
        providerId,
        model: 'import-model',
        contextTokens: 64000,
      },
    ],
  });
  const file = join(directory, 'budgets.json');
  await writeFile(
    file,
    JSON.stringify([
      {
        origin: 'https://import.test',
        model: 'import-model',
        contextTokens: 128000,
        maxOutputTokens: 8192,
      },
      { origin: 'https://import.test', model: 'tiny-model', contextTokens: 4096 },
    ]),
  );
  const run = async (apply: boolean) => {
    const result = await promisify(execFile)(
      process.execPath,
      ['scripts/import-ai-contexts.mjs', file, ...(apply ? ['--apply'] : [])],
      { env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL } },
    );
    const parsed: unknown = JSON.parse(result.stdout);
    return z.object({ matched: z.number(), updated: z.number() }).parse(parsed);
  };
  // Other fixture rows cannot match this unique provider origin/model.
  expect(await run(false)).toMatchObject({ matched: 1, updated: 0 });
  expect(await run(true)).toMatchObject({ matched: 1, updated: 1 });
  expect(await run(true)).toMatchObject({ matched: 0, updated: 0 });
  const rows = await f.db.aiFeatureConfigs.findMany({ where: { tenantId: f.tenantId } });
  expect(rows.find((r) => r.feature === 'breakdown')).toMatchObject({
    contextTokens: 128000,
    maxOutputTokens: 4096,
    version: 1,
  });
  expect(rows.find((r) => r.feature === 'weekly_report')?.contextTokens).toBeNull();
  expect(rows.find((r) => r.feature === 'risk_advice')?.contextTokens).toBeNull();
  expect(rows.find((r) => r.feature === 'requirement_analysis')?.contextTokens).toBe(64000);
});
