import { commonErrorCodes } from '../errors/error-codes.js';
import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { newId } from './id.js';
import { BusinessError } from '../errors/business-error.js';

const jsonSchema = z.json();
type JsonInput = z.infer<typeof jsonSchema>;

function canonical(value: JsonInput): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return (
    '{' +
    Object.keys(value)
      .sort()
      .map((key) => JSON.stringify(key) + ':' + canonical(value[key] ?? null))
      .join(',') +
    '}'
  );
}

// Hash only validated JSON. Dates, bigint, non-finite numbers and undefined must
// be normalized by the owning HTTP schema rather than silently collapsing to {}.
export const requestHash = (input: unknown): string =>
  createHash('sha256')
    .update(canonical(jsonSchema.parse(input)))
    .digest('hex');

const rowSchema = z
  .array(
    z.object({
      id: z.string(),
      request_hash: z.string(),
      response_json: z.unknown(),
      status: z.string(),
      expires_at: z.date(),
    }),
  )
  .length(1);

// Call only after current authorization checks, inside the SAME transaction as
// business writes. Replay never substitutes for resource existence/authorization.
export async function idempotent<T extends Prisma.InputJsonValue>(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string;
    userId: string;
    scope: string;
    key: string;
    method: string;
    path: string;
    body: unknown;
    validateReplay?: (result: T) => Promise<void>;
    upgradeReplay?: (result: unknown) => Promise<unknown>;
  },
  schema: z.ZodType<T>,
  action: () => Promise<T>,
): Promise<T> {
  if (
    typeof input.key !== 'string' ||
    typeof input.scope !== 'string' ||
    !/^[\x21-\x7e]{1,64}$/.test(input.key) ||
    !/^[a-z][a-z0-9.-]{0,39}$/.test(input.scope)
  ) {
    throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
  }
  const hash = requestHash({ method: input.method, path: input.path, body: input.body });
  const id = newId();
  const expires = new Date(Date.now() + 7 * 86400000);
  await tx.$executeRaw`INSERT INTO idempotency_keys (id,tenant_id,user_id,scope,\`key\`,request_hash,status,expires_at,created_at)
    VALUES (${id},${input.tenantId},${input.userId},${input.scope},${input.key},${hash},'processing',${expires},UTC_TIMESTAMP(3))
    ON DUPLICATE KEY UPDATE id=id`;
  const [row] = rowSchema.parse(
    await tx.$queryRaw`SELECT id,request_hash,response_json,status,expires_at FROM idempotency_keys
    WHERE tenant_id=${input.tenantId} AND user_id=${input.userId} AND scope=${input.scope} AND \`key\`=${input.key} FOR UPDATE`,
  );
  if (!row) throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);

  // Cleanup can run later than expiry. Reclaim an expired key under its existing
  // row lock so it cannot accidentally enforce indefinite retention.
  if (row.id !== id && row.expires_at.getTime() <= Date.now()) {
    await tx.idempotencyKeys.delete({ where: { id: row.id } });
    await tx.idempotencyKeys.create({
      data: {
        id,
        tenantId: input.tenantId,
        userId: input.userId,
        scope: input.scope,
        key: input.key,
        requestHash: hash,
        status: 'processing',
        expiresAt: expires,
      },
    });
  } else if (row.id !== id) {
    if (row.request_hash !== hash) throw new BusinessError(409, 'IDEMPOTENCY_CONFLICT');
    if (row.status !== 'success') throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
    const result = schema.parse(
      input.upgradeReplay ? await input.upgradeReplay(row.response_json) : row.response_json,
    );
    await input.validateReplay?.(result);
    return result;
  }

  const result = schema.parse(await action());
  await tx.idempotencyKeys.updateMany({
    where: { id },
    data: { status: 'success', responseJson: result },
  });
  return result;
}
