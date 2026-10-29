import { fixtureCode } from './support/business-code.js';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { AccessService } from '../src/modules/access/access.service.js';
import { newId } from '../src/common/utils/id.js';
let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  await f?.cleanup();
});
describe('consistent read view without write qualification locks', () => {
  it('keeps list/count consistent while revocation can commit, and denies the next request', async () => {
    const id = newId();
    await f.db.tasks.create({
      data: {
        code: fixtureCode('T'),
        id,
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: 'Read view',
        priority: 'P2',
        createdBy: f.member.userId,
      },
    });
    let ready: () => void = () => {},
      release: () => void = () => {};
    const entered = new Promise<void>((resolve) => {
      ready = resolve;
    });
    const resumed = new Promise<void>((resolve) => {
      release = resolve;
    });
    const read = f.db.$transaction(
      async (tx) => {
        await f.app.get(AccessService).project(f.member, f.tenantId, f.projectId, { tx });
        const rows = await tx.tasks.findMany({
          where: { tenantId: f.tenantId, projectId: f.projectId },
          select: { id: true },
        });
        ready();
        await resumed;
        const total = await tx.tasks.count({
          where: { tenantId: f.tenantId, projectId: f.projectId },
        });
        return { rows, total };
      },
      { timeout: 10000, isolationLevel: 'RepeatableRead' },
    );
    await entered;
    const removal = f.request(
      f.leader,
      'DELETE',
      '/members/' + f.member.userId + '?confirmUnassign=true',
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        removal,
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), 3000);
        }),
      ]);
      expect(
        result,
        'read-only scope must not block a write until the reader releases',
      ).not.toBeNull();
      expect(result?.statusCode, result?.body).toBe(204);
    } finally {
      if (timer) clearTimeout(timer);
      release();
    }
    const result = await read;
    await removal;
    expect(result.total).toBe(result.rows.length);
    expect(result.total).toBe(1);
    expect((await f.request(f.member, 'GET', '/tasks')).statusCode).toBe(404);
  });
});
