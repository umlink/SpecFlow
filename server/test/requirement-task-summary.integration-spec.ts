import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { newId } from '../src/common/utils/id.js';
import {
  requirementResponse,
  requirementTaskSummary,
} from '../src/modules/requirements/dto/requirements.dto.js';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { fixtureCode } from './support/business-code.js';
let f: ScopedFixture;
let requirementId: string;
beforeAll(async () => {
  f = await scopedFixture();
  const response = await f.request(f.member, 'POST', '/requirements', {
    title: 'Execution reference',
  });
  expect(response.statusCode, response.body).toBe(200);
  requirementId = requirementResponse.parse(response.json<unknown>()).id;
});
afterAll(async () => {
  await f?.cleanup();
});
async function read(who = f.member, id = requirementId) {
  return f.request(who, 'GET', `/requirements/${id}/task-summary`);
}
describe('requirement execution counts, real authorization and dedicated MySQL', () => {
  it('returns explicit zeros and rejects missing, malformed and inaccessible contexts', async () => {
    const response = await read();
    expect(response.statusCode).toBe(200);
    expect(requirementTaskSummary.parse(response.json<unknown>()).counts).toEqual({
      todo: 0,
      in_progress: 0,
      blocked: 0,
      done: 0,
      cancelled: 0,
    });
    expect((await read(f.member, newId())).statusCode).toBe(404);
    expect((await read(f.member, 'bad-id')).statusCode).toBe(400);
    expect((await read(f.outsider)).statusCode).toBe(404);
    await f.db.tenantMembers.updateMany({
      where: { tenantId: f.tenantId, userId: f.outsider.userId },
      data: { role: 'admin' },
    });
    expect((await read(f.outsider)).statusCode).toBe(404);
    expect((await read({ ...f.member, tenantId: newId() })).statusCode).toBe(403);
  });
  it('counts every task once by its own requirement, including independent children and cancellation', async () => {
    const parent = newId();
    await f.db.tasks.create({
      data: {
        id: parent,
        code: fixtureCode('T'),
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: 'Parent',
        priority: 'P2',
        status: 'todo',
        requirementId,
        createdBy: f.member.userId,
      },
    });
    await f.db.tasks.createMany({
      data: ['todo', 'in_progress', 'blocked', 'done', 'cancelled'].map((status) => ({
        id: newId(),
        code: fixtureCode('T'),
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: status,
        priority: 'P2',
        status,
        requirementId,
        parentTaskId: parent,
        createdBy: f.member.userId,
      })),
    });
    await f.db.tasks.create({
      data: {
        id: newId(),
        code: fixtureCode('T'),
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: 'Child detached from requirement',
        priority: 'P2',
        status: 'done',
        parentTaskId: parent,
        createdBy: f.member.userId,
      },
    });
    const response = await read();
    expect(requirementTaskSummary.parse(response.json<unknown>()).counts).toEqual({
      todo: 2,
      in_progress: 1,
      blocked: 1,
      done: 1,
      cancelled: 1,
    });
    const plan = z
      .array(z.record(z.string(), z.unknown()))
      .parse(
        await f.db
          .$queryRaw`EXPLAIN FORMAT=JSON SELECT status, COUNT(*) FROM tasks WHERE tenant_id=${f.tenantId} AND project_id=${f.projectId} AND requirement_id=${requirementId} GROUP BY status`,
      );
    expect(JSON.stringify(plan)).toContain('idx_tasks_requirement');
  });
  it('reflects reassociation immediately without changing requirement version', async () => {
    const before = requirementResponse.parse(
      (await f.request(f.member, 'GET', `/requirements/${requirementId}`)).json<unknown>(),
    );
    await f.db.tasks.updateMany({
      where: { tenantId: f.tenantId, requirementId, status: 'done' },
      data: { requirementId: null },
    });
    expect(requirementTaskSummary.parse((await read()).json<unknown>()).counts.done).toBe(0);
    const after = requirementResponse.parse(
      (await f.request(f.member, 'GET', `/requirements/${requirementId}`)).json<unknown>(),
    );
    expect(after.version).toBe(before.version);
  });
  it('allows archived reads but revalidates membership and tenant availability', async () => {
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    expect((await read()).statusCode).toBe(200);
    await f.db.projectMembers.deleteMany({
      where: { tenantId: f.tenantId, projectId: f.projectId, userId: f.member.userId },
    });
    expect((await read()).statusCode).toBe(404);
    await f.db.tenants.update({ where: { id: f.tenantId }, data: { status: 'disabled' } });
    expect((await read(f.leader)).statusCode).toBe(403);
  });
});
