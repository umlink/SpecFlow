import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import type { Actor } from '../src/modules/identity/actor.js';
import { newId } from '../src/common/utils/id.js';
import { fixtureCode } from './support/business-code.js';
import {
  projectResponseSchema,
  memberResponseSchema,
} from '../src/modules/projects/dto/projects.dto.js';
import {
  entryResponseSchema,
  entriesListSchema,
} from '../src/modules/timesheets/dto/timesheets.dto.js';

let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  await f?.cleanup();
});
beforeEach(async () => {
  // Prove the project's leader authority independently of organization ownership.
  await f.db.tenantMembers.updateMany({
    where: { tenantId: f.tenantId },
    data: { role: 'member', status: 'active' },
  });
  await f.db.projects.update({
    where: { id: f.projectId },
    data: { leaderId: f.leader.userId, status: 'active' },
  });
  for (const actor of [f.leader, f.member, f.outsider]) {
    const role = actor.userId === f.leader.userId ? 'leader' : 'member';
    await f.db.projectMembers.upsert({
      where: { projectId_userId: { projectId: f.projectId, userId: actor.userId } },
      create: {
        id: newId(),
        tenantId: f.tenantId,
        projectId: f.projectId,
        userId: actor.userId,
        role,
        joinedAt: new Date(),
      },
      update: { role, status: 'active', removedAt: null },
    });
  }
});
async function version() {
  return (await f.db.projects.findUniqueOrThrow({ where: { id: f.projectId } })).version;
}
async function role(user: Actor, value: 'admin' | 'member', who = f.leader) {
  const response = await f.request(who, 'PATCH', `/members/${user.userId}/role`, {
    role: value,
    version: await version(),
  });
  expect(response.statusCode, response.body).toBe(200);
  return memberResponseSchema.parse(response.json<unknown>());
}

describe('project administrators, real HTTP and dedicated MySQL', () => {
  it('assigns multiple admins atomically, replays once and revokes management immediately', async () => {
    const initialVersion = await version();
    const key = newId();
    const body = { role: 'admin', version: initialVersion };
    const path = `/members/${f.member.userId}/role`;
    const first = await f.request(f.leader, 'PATCH', path, body, key);
    expect(first.statusCode, first.body).toBe(200);
    const replay = await f.request(f.leader, 'PATCH', path, body, key);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json<unknown>()).toEqual(first.json<unknown>());
    expect(await version()).toBe(initialVersion + 1);
    expect(
      await f.db.auditLogs.count({
        where: { tenantId: f.tenantId, action: 'project.member.role', objectId: f.projectId },
      }),
    ).toBe(1);
    await role(f.outsider, 'admin');
    const management = await f.request(f.member, 'GET', '/management');
    expect(management.statusCode, management.body).toBe(200);
    expect(projectResponseSchema.parse(management.json<unknown>())).toMatchObject({
      canManage: true,
      canGovern: false,
    });
    expect(
      (
        await f.request(f.member, 'PATCH', '', {
          version: await version(),
          name: 'Maintained by admin',
        })
      ).statusCode,
    ).toBe(200);
    await role(f.member, 'member');
    expect((await f.request(f.member, 'GET', '/management')).statusCode).toBe(403);
    expect(
      (
        await f.request(f.member, 'PATCH', '', {
          version: await version(),
          name: 'Denied after revocation',
        })
      ).statusCode,
    ).toBe(403);
    expect((await f.request(f.member, 'GET', '')).statusCode).toBe(200);
    // The other administrator retains delegated authority.
    expect((await f.request(f.outsider, 'GET', '/management')).statusCode).toBe(200);
  });

  it('protects leadership, other admins and self while allowing ordinary member maintenance', async () => {
    await role(f.member, 'admin');
    for (const userId of [f.member.userId, f.outsider.userId]) {
      expect(
        (
          await f.request(f.member, 'PATCH', `/members/${userId}/role`, {
            role: 'admin',
            version: await version(),
          })
        ).statusCode,
      ).toBe(403);
    }
    for (const path of ['/archive', '/restore', '/leader-transfer']) {
      const response = await f.request(f.member, 'POST', path, {
        version: await version(),
        ...(path === '/leader-transfer' ? { targetUserId: f.outsider.userId } : {}),
      });
      expect(response.statusCode, response.body).toBe(403);
    }
    expect((await f.request(f.member, 'DELETE', `/members/${f.leader.userId}`)).statusCode).toBe(
      409,
    );
    expect((await f.request(f.member, 'DELETE', `/members/${f.member.userId}`)).statusCode).toBe(
      403,
    );
    await role(f.outsider, 'admin');
    expect((await f.request(f.member, 'DELETE', `/members/${f.outsider.userId}`)).statusCode).toBe(
      403,
    );
    await role(f.outsider, 'member');
    expect((await f.request(f.member, 'DELETE', `/members/${f.outsider.userId}`)).statusCode).toBe(
      204,
    );
    expect(
      (await f.request(f.member, 'POST', '/members', { userId: f.outsider.userId })).statusCode,
    ).toBe(200);
    expect(
      (
        await f.db.projectMembers.findUniqueOrThrow({
          where: { projectId_userId: { projectId: f.projectId, userId: f.outsider.userId } },
        })
      ).role,
    ).toBe('member');
  });

  it('rejects stale, invalid, removed and disabled targets without mutating roles', async () => {
    const initial = await version();
    await role(f.member, 'admin');
    expect(
      (
        await f.request(f.leader, 'PATCH', `/members/${f.outsider.userId}/role`, {
          role: 'admin',
          version: initial,
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await f.request(f.leader, 'PATCH', `/members/${f.outsider.userId}/role`, {
          role: 'leader',
          version: await version(),
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await f.request(f.leader, 'PATCH', `/members/${f.leader.userId}/role`, {
          role: 'member',
          version: await version(),
        })
      ).statusCode,
    ).toBe(409);
    await f.db.projectMembers.updateMany({
      where: { projectId: f.projectId, userId: f.outsider.userId },
      data: { status: 'removed' },
    });
    expect(
      (
        await f.request(f.leader, 'PATCH', `/members/${f.outsider.userId}/role`, {
          role: 'admin',
          version: await version(),
        })
      ).statusCode,
    ).toBe(404);
    await f.db.users.update({ where: { id: f.outsider.userId }, data: { status: 'disabled' } });
    try {
      expect(
        (
          await f.request(f.leader, 'PATCH', `/members/${f.outsider.userId}/role`, {
            role: 'admin',
            version: await version(),
          })
        ).statusCode,
      ).toBe(400);
    } finally {
      await f.db.users.update({ where: { id: f.outsider.userId }, data: { status: 'active' } });
    }
  });

  it('serializes same-version role changes and preserves administrator roles during leadership transfer', async () => {
    const initial = await version();
    const outcomes = await Promise.all(
      [f.member, f.outsider].map((actor) =>
        f.request(f.leader, 'PATCH', `/members/${actor.userId}/role`, {
          role: 'admin',
          version: initial,
        }),
      ),
    );
    expect(outcomes.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await version()).toBe(initial + 1);
    await role(f.member, 'admin');
    await role(f.outsider, 'admin');
    const transfer = await f.request(f.leader, 'POST', '/leader-transfer', {
      targetUserId: f.member.userId,
      version: await version(),
    });
    expect(transfer.statusCode, transfer.body).toBe(200);
    const members = await f.db.projectMembers.findMany({
      where: { projectId: f.projectId },
      select: { userId: true, role: true },
    });
    expect(members).toEqual(
      expect.arrayContaining([
        { userId: f.leader.userId, role: 'member' },
        { userId: f.member.userId, role: 'leader' },
        { userId: f.outsider.userId, role: 'admin' },
      ]),
    );
    expect((await f.request(f.leader, 'GET', '/management')).statusCode).toBe(403);
  });

  it('keeps archived business read-only while allowing ordinary membership maintenance', async () => {
    await role(f.member, 'admin');
    expect(
      (await f.request(f.leader, 'POST', '/archive', { version: await version() })).statusCode,
    ).toBe(200);
    expect(
      (await f.request(f.member, 'PATCH', '', { version: await version(), name: 'Archived' }))
        .statusCode,
    ).toBe(409);
    expect(
      (await f.request(f.member, 'POST', '/restore', { version: await version() })).statusCode,
    ).toBe(403);
    expect((await f.request(f.member, 'DELETE', `/members/${f.outsider.userId}`)).statusCode).toBe(
      204,
    );
    expect(
      (await f.request(f.member, 'POST', '/members', { userId: f.outsider.userId })).statusCode,
    ).toBe(200);
    await role(f.outsider, 'admin');
    expect(
      (await f.request(f.leader, 'POST', '/restore', { version: await version() })).statusCode,
    ).toBe(200);
  });

  it('keeps nonmember organization administration separate from content and rejects removed admins', async () => {
    await f.db.projectMembers.updateMany({
      where: { projectId: f.projectId, userId: f.outsider.userId },
      data: { status: 'removed' },
    });
    await f.db.tenantMembers.updateMany({
      where: { tenantId: f.tenantId, userId: f.outsider.userId },
      data: { role: 'admin' },
    });
    await role(f.member, 'admin', f.outsider);
    expect((await f.request(f.outsider, 'GET', '')).statusCode).toBe(404);
    expect((await f.request(f.outsider, 'GET', '/management')).statusCode).toBe(200);
    await f.db.projectMembers.updateMany({
      where: { projectId: f.projectId, userId: f.member.userId },
      data: { status: 'removed' },
    });
    expect((await f.request(f.member, 'GET', '/management')).statusCode).toBe(403);
    expect((await f.request(f.member, 'GET', '/tasks')).statusCode).toBe(404);
  });

  it('extends legacy object management without bypassing object state or relation constraints', async () => {
    const requirement = await f.db.requirements.create({
      data: {
        id: newId(),
        code: fixtureCode('R'),
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: 'Managed requirement',
        priority: 'P2',
        createdBy: f.leader.userId,
      },
    });
    const task = await f.db.tasks.create({
      data: {
        id: newId(),
        code: fixtureCode('T'),
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: 'Managed task',
        priority: 'P2',
        createdBy: f.leader.userId,
      },
    });
    const defect = await f.db.defects.create({
      data: {
        id: newId(),
        code: fixtureCode('D'),
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: 'Unassigned defect',
        severity: 'medium',
        priority: 'P2',
        reporterId: f.leader.userId,
        createdBy: f.leader.userId,
      },
    });
    const folder = await f.db.requirementResources.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        projectId: f.projectId,
        requirementId: requirement.id,
        category: 'prd',
        nodeType: 'folder',
        name: 'Original',
        normalizedName: 'original',
        createdBy: f.leader.userId,
        updatedBy: f.leader.userId,
      },
    });
    const folderPath = `/requirements/${requirement.id}/resources/${folder.id}?version=${folder.version}&treeVersion=${requirement.resourceVersion}`;
    const child = await f.db.tasks.create({
      data: {
        id: newId(),
        code: fixtureCode('T'),
        tenantId: f.tenantId,
        projectId: f.projectId,
        parentTaskId: task.id,
        title: 'Child task',
        priority: 'P2',
        createdBy: f.leader.userId,
      },
    });
    expect(
      (await f.request(f.member, 'PATCH', `/defects/${defect.id}`, { version: 0, title: 'Denied' }))
        .statusCode,
    ).toBe(403);
    expect((await f.request(f.member, 'DELETE', folderPath)).statusCode).toBe(403);
    expect((await f.request(f.member, 'DELETE', `/tasks/${task.id}?version=0`)).statusCode).toBe(
      403,
    );
    await role(f.member, 'admin');
    expect(
      (
        await f.request(f.member, 'PATCH', `/defects/${defect.id}`, {
          version: 0,
          title: 'Maintained defect',
        })
      ).statusCode,
    ).toBe(200);
    expect((await f.request(f.member, 'DELETE', folderPath)).statusCode).toBe(204);
    expect(await f.db.requirementResources.findUnique({ where: { id: folder.id } })).toBeNull();
    expect((await f.request(f.member, 'DELETE', `/tasks/${task.id}?version=0`)).statusCode).toBe(
      409,
    );
    expect((await f.request(f.member, 'DELETE', `/tasks/${child.id}?version=0`)).statusCode).toBe(
      204,
    );
    expect((await f.request(f.member, 'DELETE', `/tasks/${task.id}?version=0`)).statusCode).toBe(
      204,
    );
    expect(await f.db.tasks.findUnique({ where: { id: task.id } })).toBeNull();
    const current = await f.db.requirements.findUniqueOrThrow({ where: { id: requirement.id } });
    expect(
      (
        await f.request(
          f.member,
          'DELETE',
          `/requirements/${requirement.id}?version=${current.version}`,
        )
      ).statusCode,
    ).toBe(204);
  });

  it('inherits full timesheet management and loses it after demotion', async () => {
    const date = '2026-01-05';
    const range = `startDate=${date}&endDate=${date}&userId=${f.leader.userId}`;
    expect((await f.request(f.member, 'GET', `/time-entries?${range}`)).statusCode).toBe(403);
    await role(f.member, 'admin');
    const created = await f.request(f.member, 'POST', '/time-entries', {
      userId: f.leader.userId,
      workDate: date,
      hours: '2.00',
    });
    expect(created.statusCode, created.body).toBe(200);
    const entry = entryResponseSchema.parse(created.json<unknown>());
    const listed = await f.request(f.member, 'GET', `/time-entries?${range}`);
    expect(listed.statusCode, listed.body).toBe(200);
    expect(entriesListSchema.parse(listed.json<unknown>()).total).toBeGreaterThan(0);
    const updated = await f.request(f.member, 'PATCH', `/time-entries/${entry.id}`, {
      version: entry.version,
      hours: '3.00',
    });
    expect(updated.statusCode, updated.body).toBe(200);
    expect(
      (await f.db.timeEntries.findUniqueOrThrow({ where: { id: entry.id } })).hours.toFixed(2),
    ).toBe('3.00');
    await role(f.member, 'member');
    expect((await f.request(f.member, 'GET', `/time-entries?${range}`)).statusCode).toBe(403);
    expect(
      (
        await f.request(
          f.member,
          'DELETE',
          `/time-entries/${entry.id}?version=${entry.version + 1}`,
        )
      ).statusCode,
    ).toBe(403);
    await role(f.member, 'admin');
    expect(
      (
        await f.request(
          f.member,
          'DELETE',
          `/time-entries/${entry.id}?version=${entry.version + 1}`,
        )
      ).statusCode,
    ).toBe(204);
  });
});
