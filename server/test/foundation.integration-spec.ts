import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { BusinessError } from '../src/common/errors/business-error.js';
import { writeAudit } from '../src/common/utils/audit.js';
import { newId } from '../src/common/utils/id.js';
import { idempotent } from '../src/common/utils/idempotency.js';
import { testDatabase } from './support/database.js';

const db = testDatabase();
const userId = newId();
const tenantId = newId();
const projectIds: string[] = [];
const resultSchema = z.strictObject({ id: z.string() });
let effects = 0;

function command(key: string, path = '/foundation/projects', version = 1) {
  return {
    tenantId,
    userId,
    scope: 'project.create',
    key,
    method: 'POST',
    path,
    body: { version },
  };
}

async function createProject(tx: Prisma.TransactionClient): Promise<{ id: string }> {
  effects += 1;
  const id = newId();
  projectIds.push(id);
  await tx.projects.create({
    data: {
      id,
      tenantId,
      key: 'F' + effects,
      name: 'Foundation integration fixture',
      leaderId: userId,
      createdBy: userId,
    },
  });
  await writeAudit(tx, {
    tenantId,
    actorUserId: userId,
    action: 'project.create',
    objectType: 'project',
    objectId: id,
  });
  return { id };
}

beforeAll(async () => {
  await db.users.create({
    data: {
      id: userId,
      email: 'foundation-' + userId + '@test.invalid',
      username: 'foundation-' + userId,
      passwordHash: 'fixture-not-a-login-credential',
      displayName: 'Foundation fixture',
    },
  });
  await db.tenants.create({
    data: { id: tenantId, name: 'Foundation fixture', slug: 'foundation-' + tenantId },
  });
});

afterAll(async () => {
  // Delete only rows owned by this randomly identified fixture, never reset the
  // test database: other independently developed modules may be testing here.
  await db.$transaction(async (tx) => {
    await tx.idempotencyKeys.deleteMany({ where: { tenantId, userId } });
    await tx.auditLogs.deleteMany({ where: { tenantId, actorUserId: userId } });
    await tx.projects.deleteMany({ where: { tenantId, id: { in: projectIds } } });
    await tx.tenants.deleteMany({ where: { id: tenantId } });
    await tx.users.deleteMany({ where: { id: userId } });
  });
  await db.$disconnect();
});

describe('transactional write foundation on MySQL', () => {
  it('replays a same-key success without another business row or audit', async () => {
    const input = command('same-key');
    const first = await db.$transaction((tx) =>
      idempotent(tx, input, resultSchema, () => createProject(tx)),
    );
    const second = await db.$transaction((tx) =>
      idempotent(tx, input, resultSchema, () => createProject(tx)),
    );
    expect(second).toEqual(first);
    expect(await db.projects.count({ where: { id: first.id } })).toBe(1);
    expect(await db.auditLogs.count({ where: { tenantId, objectId: first.id } })).toBe(1);
  });

  it('rejects the same key for another resource or another version', async () => {
    const input = command('bound-input', '/foundation/projects/a');
    await db.$transaction((tx) => idempotent(tx, input, resultSchema, () => createProject(tx)));
    for (const changed of [
      command('bound-input', '/foundation/projects/b'),
      command('bound-input', '/foundation/projects/a', 2),
    ]) {
      await expect(
        db.$transaction((tx) => idempotent(tx, changed, resultSchema, () => createProject(tx))),
      ).rejects.toMatchObject({
        response: { code: 'IDEMPOTENCY_CONFLICT' },
      });
    }
    expect(await db.idempotencyKeys.count({ where: { tenantId, key: 'bound-input' } })).toBe(1);
  });

  it('keeps keys case-sensitive in the real unique index', async () => {
    const first = await db.$transaction((tx) =>
      idempotent(tx, command('CaseKey'), resultSchema, () => createProject(tx)),
    );
    const second = await db.$transaction((tx) =>
      idempotent(tx, command('casekey'), resultSchema, () => createProject(tx)),
    );
    expect(first.id).not.toBe(second.id);
  });

  it('rolls back key, business data and audit when an action fails', async () => {
    const before = projectIds.length;
    await expect(
      db.$transaction((tx) =>
        idempotent(tx, command('rollback'), resultSchema, async () => {
          await createProject(tx);
          throw new BusinessError(409, 'STATE_CONFLICT');
        }),
      ),
    ).rejects.toMatchObject({ response: { code: 'STATE_CONFLICT' } });
    const failedId = projectIds[before];
    expect(failedId).toBeDefined();
    expect(await db.idempotencyKeys.count({ where: { tenantId, key: 'rollback' } })).toBe(0);
    expect(await db.projects.count({ where: { id: failedId } })).toBe(0);
    expect(await db.auditLogs.count({ where: { tenantId, objectId: failedId } })).toBe(0);
    const retry = await db.$transaction((tx) =>
      idempotent(tx, command('rollback'), resultSchema, () => createProject(tx)),
    );
    expect(await db.projects.count({ where: { id: retry.id } })).toBe(1);
  });

  it('does not retain a completed key when its outer transaction rolls back', async () => {
    await expect(
      db.$transaction(async (tx) => {
        await idempotent(tx, command('outer-rollback'), resultSchema, () => createProject(tx));
        throw new Error('Simulated later database use-case failure');
      }),
    ).rejects.toThrow('Simulated later database use-case failure');
    expect(await db.idempotencyKeys.count({ where: { tenantId, key: 'outer-rollback' } })).toBe(0);
  });

  it('serializes simultaneous same-key requests into one effect', async () => {
    const before = effects;
    const input = command('concurrent');
    const responses = await Promise.all([
      db.$transaction((tx) => idempotent(tx, input, resultSchema, () => createProject(tx))),
      db.$transaction((tx) => idempotent(tx, input, resultSchema, () => createProject(tx))),
    ]);
    expect(responses[0]).toEqual(responses[1]);
    expect(effects - before).toBe(1);
  });

  it('reclaims an expired short-write key without relying on a punctual cleanup job', async () => {
    const first = await db.$transaction((tx) =>
      idempotent(tx, command('expired'), resultSchema, () => createProject(tx)),
    );
    await db.idempotencyKeys.updateMany({
      where: { tenantId, key: 'expired' },
      data: { expiresAt: new Date('2000-01-01T00:00:00Z') },
    });
    const second = await db.$transaction((tx) =>
      idempotent(tx, command('expired', '/foundation/projects', 2), resultSchema, () =>
        createProject(tx),
      ),
    );
    expect(second.id).not.toBe(first.id);
    expect(await db.idempotencyKeys.count({ where: { tenantId, key: 'expired' } })).toBe(1);
  });
});
