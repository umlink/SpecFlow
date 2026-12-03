import { afterAll, beforeAll, expect, it } from 'vitest';
import { newId } from '../src/common/utils/id.js';
import { projectCodingRulesResponse } from '../src/modules/projects/dto/project-coding-rules.dto.js';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';

let fixture: ScopedFixture;
beforeAll(async () => {
  fixture = await scopedFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});

it('scopes reads and writes, prevents stale saves, and versions clearing the Markdown', async () => {
  const f = fixture;
  const path = '/coding-rules';
  const read = async (actor: typeof f.member) => {
    const response = await f.request(actor, 'GET', path);
    expect(response.statusCode).toBe(200);
    return projectCodingRulesResponse.parse(response.json());
  };
  const save = (actor: typeof f.member, version: number, contentMd: string) =>
    f.request(actor, 'PATCH', path, { version, contentMd });

  expect(await read(f.member)).toEqual({
    contentMd: '',
    version: 0,
    canEdit: false,
    updatedAt: null,
    updatedBy: null,
  });
  expect((await save(f.member, 0, 'Forbidden')).statusCode).toBe(403);
  expect((await f.request(f.outsider, 'GET', path)).statusCode).toBe(404);

  await f.db.tenantMembers.updateMany({
    where: { tenantId: f.tenantId, userId: f.leader.userId },
    data: { role: 'member' },
  });
  await f.db.projectMembers.updateMany({
    where: { tenantId: f.tenantId, projectId: f.projectId, userId: f.member.userId },
    data: { role: 'admin' },
  });
  expect((await read(f.member)).canEdit).toBe(true);
  expect((await read(f.leader)).canEdit).toBe(true);

  const saved = await Promise.all([
    save(f.leader, 0, '# Team rules'),
    save(f.member, 0, '# Project rules'),
  ]);
  expect(saved.map((response) => response.statusCode).sort()).toEqual([200, 409]);
  const current = await read(f.member);
  expect(current.version).toBe(1);
  expect(['# Team rules', '# Project rules']).toContain(current.contentMd);
  expect(current.updatedBy).not.toBeNull();
  expect(
    await f.db.auditLogs.count({
      where: { tenantId: f.tenantId, action: 'project.coding_rules.update' },
    }),
  ).toBe(1);

  await f.db.tenantMembers.updateMany({
    where: { tenantId: f.tenantId, userId: f.outsider.userId },
    data: { role: 'admin' },
  });
  expect((await save(f.outsider, 1, '')).statusCode).toBe(404);
  await f.db.projectMembers.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      projectId: f.projectId,
      userId: f.outsider.userId,
      role: 'member',
      joinedAt: new Date(),
    },
  });
  const cleared = await save(f.outsider, 1, '');
  expect(cleared.statusCode).toBe(200);
  expect(projectCodingRulesResponse.parse(cleared.json())).toMatchObject({
    contentMd: '',
    version: 2,
    updatedBy: { id: f.outsider.userId },
  });
  const same = await save(f.outsider, 2, '   ');
  expect(projectCodingRulesResponse.parse(same.json()).version).toBe(2);

  await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
  expect((await read(f.outsider)).canEdit).toBe(false);
  expect((await save(f.outsider, 2, '# Archived')).statusCode).toBe(409);
});
