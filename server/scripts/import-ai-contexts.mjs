import { readFile } from 'node:fs/promises';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';

// One-time upgrade input contains model budgets only, never provider API keys.
const rowsSchema = z.array(
  z.object({
    origin: z
      .string()
      .url()
      .refine((value) => new URL(value).origin === value),
    model: z.string().min(1),
    contextTokens: z.number().int().min(1).max(10000000),
  }),
);
const file = process.argv[2];
if (!file) throw new Error('Usage: pnpm ai:contexts:import <budget-json-file> [--apply]');
const client = new PrismaClient();
try {
  const input = rowsSchema.parse(JSON.parse(await readFile(file, 'utf8')));
  const budgets = new Map();
  for (const row of input) {
    const key = JSON.stringify([row.origin, row.model]);
    if (budgets.has(key)) throw new Error('Duplicate origin/model budget.');
    budgets.set(key, row.contextTokens);
  }
  const apply = process.argv.includes('--apply');
  const result = await client.$transaction(async (tx) => {
    const configs = await tx.aiFeatureConfigs.findMany({
      where: { contextTokens: null },
      include: { providerIdRelation: true },
    });
    let matched = 0;
    let updated = 0;
    for (const config of configs) {
      if (!config.providerIdRelation || !config.model) continue;
      const origin = new URL(config.providerIdRelation.baseUrl).origin;
      const contextTokens = budgets.get(JSON.stringify([origin, config.model]));
      if (contextTokens === undefined || config.maxOutputTokens >= contextTokens) continue;
      matched++;
      if (apply) {
        await tx.$queryRaw`SELECT tenant_id FROM tenant_settings WHERE tenant_id=${config.tenantId} FOR UPDATE`;
        const result = await tx.aiFeatureConfigs.updateMany({
          where: { id: config.id, version: config.version, contextTokens: null },
          data: { contextTokens, version: { increment: 1 } },
        });
        updated += result.count;
        if (result.count) {
          await tx.aiRequests.updateMany({
            where: {
              tenantId: config.tenantId,
              feature: config.feature,
              OR: [{ status: 'processing' }, { status: 'success', confirmedAt: null }],
            },
            data: {
              status: 'invalid',
              errorCode: 'AI_REQUEST_INVALIDATED',
              finishedAt: new Date(),
            },
          });
        }
      }
    }
    return { apply, missingBefore: configs.length, matched, updated };
  });
  console.log(JSON.stringify(result));
} catch {
  // Configuration/database failures must not reveal connection strings or file contents.
  console.error('AI_CONTEXT_IMPORT_FAILED: check the budget file and database migration.');
  process.exitCode = 1;
} finally {
  await client.$disconnect();
}
