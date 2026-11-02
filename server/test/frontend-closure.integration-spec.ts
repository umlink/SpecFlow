import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import {
  memberListSchema,
  projectResponseSchema,
} from '../src/modules/projects/dto/projects.dto.js';

let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  await f?.cleanup();
});

describe('project management display and member-add candidates', () => {
  it('denies ordinary members and outsiders access to the organization candidate list', async () => {
    expect((await f.request(f.member, 'GET', '/member-add-candidates')).statusCode).toBe(403);
    expect((await f.request(f.outsider, 'GET', '/member-add-candidates')).statusCode).toBe(403);
    const project = await f.request(f.member, 'GET', '');
    expect(projectResponseSchema.parse(project.json<unknown>()).canManage).toBe(false);
  });

  it('allows a project leader with the ordinary organization role and returns only membership fields', async () => {
    await f.db.$transaction([
      f.db.projects.update({ where: { id: f.projectId }, data: { leaderId: f.member.userId } }),
      f.db.projectMembers.updateMany({
        where: { projectId: f.projectId, userId: f.member.userId },
        data: { role: 'leader' },
      }),
    ]);
    const project = await f.request(f.member, 'GET', '');
    expect(projectResponseSchema.parse(project.json<unknown>()).canManage).toBe(true);
    const response = await f.request(f.member, 'GET', '/member-add-candidates?offset=0&limit=1');
    expect(response.statusCode, response.body).toBe(200);
    const page = memberListSchema.parse(response.json<unknown>());
    expect(page.items).toHaveLength(1);
    expect(page.total).toBe(3);
    expect(Object.keys(page.items[0] ?? {}).sort()).toEqual([
      'displayName',
      'id',
      'joinedAt',
      'role',
      'status',
      'userId',
    ]);
    const outsider = await f.request(f.member, 'GET', '/member-add-candidates?q=member&limit=100');
    expect(
      memberListSchema
        .parse(outsider.json<unknown>())
        .items.some((item) => item.userId === f.outsider.userId),
    ).toBe(true);
    await f.db.tenantMembers.updateMany({
      where: { tenantId: f.tenantId, userId: f.outsider.userId },
      data: { status: 'disabled' },
    });
    const after = await f.request(f.member, 'GET', '/member-add-candidates?limit=100');
    expect(
      memberListSchema
        .parse(after.json<unknown>())
        .items.some((item) => item.userId === f.outsider.userId),
    ).toBe(false);
  });

  it('rechecks a former project leader instead of trusting the same access token', async () => {
    await f.db.$transaction([
      f.db.projects.update({ where: { id: f.projectId }, data: { leaderId: f.leader.userId } }),
      f.db.projectMembers.updateMany({
        where: { projectId: f.projectId, userId: f.member.userId },
        data: { role: 'member' },
      }),
    ]);
    expect((await f.request(f.member, 'GET', '/member-add-candidates')).statusCode).toBe(403);
    const project = await f.request(f.member, 'GET', '');
    expect(projectResponseSchema.parse(project.json<unknown>()).canManage).toBe(false);
  });
});
