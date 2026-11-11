import { createHash, randomBytes } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { fixtureCode } from './support/business-code.js';
import { newId } from '../src/common/utils/id.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { TasksService } from '../src/modules/tasks/tasks.service.js';
import { planningCommit } from '../src/modules/developer-access/developer-planning.dto.js';

let f: ScopedFixture, other: ScopedFixture, token: string, secondToken: string;
const envelope = z.object({
  result: z.object({
    isError: z.boolean().optional(),
    content: z.array(z.object({ text: z.string() })),
  }),
});
async function call(args: object, bearer = token) {
  return f.app.inject({
    method: 'POST',
    url: '/api/mcp',
    headers: {
      authorization: 'Bearer ' + bearer,
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-11-25',
    },
    payload: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'create_requirement_tasks',
        arguments: args,
      },
    },
  });
}
type Response = Awaited<ReturnType<typeof call>>;
function ok(response: Response) {
  expect(response.statusCode).toBe(200);
  const result = envelope.parse(response.json<unknown>()).result;
  expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
  const text = result.content[0]?.text;
  if (!text) throw new Error('Missing MCP content');
  return z
    .object({ data: planningCommit.extend({ replayed: z.boolean() }) })
    .parse(JSON.parse(text)).data;
}
function fail(response: Response, code?: string) {
  if (response.statusCode !== 200) {
    expect([401, 403]).toContain(response.statusCode);
    return;
  }
  const result = envelope.parse(response.json<unknown>()).result;
  expect(result.isError).toBe(true);
  if (code) {
    const text = result.content[0]?.text;
    if (!text) throw new Error('Missing MCP error');
    expect(z.object({ code: z.string() }).parse(JSON.parse(text)).code).toBe(code);
  }
}
async function requirement(extra: Partial<Prisma.RequirementsUncheckedCreateInput> = {}) {
  return f.db.requirements.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: fixtureCode('R'),
      title: 'Reviewed requirement',
      priority: 'P2',
      status: 'confirmed',
      acceptanceCriteriaMd: '保存后重新读取可见，权限错误不写入',
      createdBy: f.leader.userId,
      ...extra,
    },
  });
}
function input(requirementId: string, extra: object = {}) {
  return {
    projectId: f.projectId,
    requirementId,
    sourceVersion: 0,
    expectedTasks: [],
    tasks: [{ title: 'Deliver the reviewed use case', descriptionMd: '验收：实际保存并回读。' }],
    idempotencyKey: newId(),
    ...extra,
  };
}
async function existingTask(
  requirementId: string,
  extra: Partial<Prisma.TasksUncheckedCreateInput> = {},
) {
  return f.db.tasks.create({
    data: {
      id: newId(),
      code: fixtureCode('T'),
      tenantId: f.tenantId,
      projectId: f.projectId,
      requirementId,
      title: 'Existing coverage',
      priority: 'P2',
      createdBy: f.leader.userId,
      ...extra,
    },
  });
}
beforeAll(async () => {
  f = await scopedFixture(undefined, { legacyMcp: true });
  other = await scopedFixture(undefined, { legacyMcp: true });
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  const tokens = f.app.get(DeveloperTokensService);
  token = (await tokens.create(f.member, f.tenantId, { name: 'planner' })).token;
  // Seed an existing second PAT to retain coverage for historical installations.
  secondToken = 'afp_' + randomBytes(32).toString('base64url');
  const original = await f.db.personalAccessTokens.findFirstOrThrow({
    where: { tenantId: f.tenantId, userId: f.member.userId },
  });
  await f.db.personalAccessTokens.create({
    data: {
      ...original,
      id: newId(),
      name: 'Legacy planner',
      tokenHash: createHash('sha256').update(secondToken).digest('hex'),
      tokenValue: secondToken,
      tokenPrefix: secondToken.slice(0, 12),
    },
  });
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  if (f) {
    await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
    await f.db.requirementResources.deleteMany({ where: { tenantId: f.tenantId } });
    await f.cleanup();
  }
  await other?.cleanup();
});

describe('MCP reviewed requirement task planning', () => {
  it('creates todo tasks with inherited iteration and restricted assignment, then replays original snapshots', async () => {
    const iteration = await f.db.iterations.create({
      data: {
        id: newId(),
        code: fixtureCode('I'),
        tenantId: f.tenantId,
        projectId: f.projectId,
        name: 'Planned',
        plannedStartDate: new Date('2026-11-02'),
        plannedEndDate: new Date('2026-11-13'),
        createdBy: f.leader.userId,
      },
    });
    const source = await requirement({ iterationId: iteration.id });
    const args = input(source.id, {
      tasks: [
        {
          title: 'Persist and read back',
          descriptionMd: 'Acceptance: saved content is visible',
          estimateHours: '2.5',
        },
        { title: 'Reject unauthorized updates', assignment: 'me', priority: 'P1' },
      ],
    });
    const first = ok(await call(args));
    expect(first.replayed).toBe(false);
    expect(first.createdTasks).toHaveLength(2);
    expect(first.createdTasks[0]).toMatchObject({
      status: 'todo',
      requirementId: source.id,
      assignee: null,
      iterationId: iteration.id,
      estimateHours: '2.50',
    });
    expect(first.createdTasks[1]?.assignee?.id).toBe(f.member.userId);
    const firstId = first.createdTasks[0]?.id;
    if (!firstId) throw new Error('Missing task');
    await f.db.tasks.update({
      where: { id: firstId },
      data: { status: 'in_progress', version: 1 },
    });
    const replay = ok(await call(args));
    expect(replay.replayed).toBe(true);
    expect(replay.createdTasks).toEqual(first.createdTasks);
    expect(await f.db.tasks.count({ where: { requirementId: source.id } })).toBe(2);
    expect(
      await f.db.taskStatusHistory.count({
        where: { taskId: { in: first.createdTasks.map((task) => task.id) } },
      }),
    ).toBe(2);
    expect(
      await f.db.auditLogs.count({
        where: { tenantId: f.tenantId, objectId: source.id, action: 'developer.tasks.create' },
      }),
    ).toBe(1);
    expect(await f.db.requirements.findUniqueOrThrow({ where: { id: source.id } })).toMatchObject({
      status: 'confirmed',
      version: 0,
    });
    fail(
      await call({ ...args, tasks: [{ title: 'Changed body under same key' }] }),
      'IDEMPOTENCY_CONFLICT',
    );
    fail(await call(args, secondToken), 'IDEMPOTENCY_CONFLICT');
    expect(await f.db.aiRequests.count({ where: { tenantId: f.tenantId } })).toBe(0);
  });
  it('supports the full eight-task batch within the existing transaction budget', async () => {
    const source = await requirement();
    const result = ok(
      await call(
        input(source.id, {
          tasks: Array.from({ length: 8 }, (_, i) => ({ title: 'Bounded task ' + i })),
        }),
      ),
    );
    expect(result.createdTasks).toHaveLength(8);
  });
  it('rejects changed requirements and incomplete or changed task collections', async () => {
    const source = await requirement();
    const task = await existingTask(source.id);
    fail(await call(input(source.id)), 'SOURCE_CHANGED');
    const args = input(source.id, { expectedTasks: [{ id: task.id, version: task.version }] });
    await f.db.tasks.update({ where: { id: task.id }, data: { version: 1 } });
    fail(await call(args), 'SOURCE_CHANGED');
    await f.db.requirements.update({ where: { id: source.id }, data: { version: 1 } });
    fail(
      await call(input(source.id, { expectedTasks: [{ id: task.id, version: 1 }] })),
      'SOURCE_CHANGED',
    );
    expect(await f.db.tasks.count({ where: { requirementId: source.id } })).toBe(1);
  });
  it('revalidates selected PRD revisions and object ownership before creating tasks', async () => {
    const source = await requirement(),
      otherSource = await requirement();
    const attachmentId = newId(),
      resourceId = newId();
    await f.db.attachments.create({
      data: {
        id: attachmentId,
        tenantId: f.tenantId,
        projectId: f.projectId,
        uploaderId: f.member.userId,
        storageKey: 'planning-test/' + attachmentId,
        originalName: 'prd.md',
        mimeType: 'text/markdown',
        sizeBytes: 10,
        status: 'active',
        purpose: 'requirement_prd',
        intendedRequirementId: source.id,
        uploadCompletedAt: new Date(),
      },
    });
    await f.db.requirementResources.create({
      data: {
        id: resourceId,
        tenantId: f.tenantId,
        projectId: f.projectId,
        requirementId: source.id,
        category: 'prd',
        nodeType: 'file',
        name: 'prd.md',
        normalizedName: 'prd.md',
        attachmentId,
        createdBy: f.member.userId,
        updatedBy: f.member.userId,
      },
    });
    const sources = [{ resourceId, contentRevision: 1 }];
    fail(await call(input(otherSource.id, { sources })), 'SOURCE_CHANGED');
    await f.db.requirementResources.update({
      where: { id: resourceId },
      data: { contentRevision: 2 },
    });
    fail(await call(input(source.id, { sources })), 'SOURCE_CHANGED');
    const result = ok(
      await call(input(source.id, { sources: [{ resourceId, contentRevision: 2 }] })),
    );
    expect(result.createdTasks[0]?.requirementId).toBe(source.id);
  });
  it('rejects duplicate work while allowing an explicitly read cancelled task to be replaced', async () => {
    const source = await requirement();
    fail(
      await call(input(source.id, { tasks: [{ title: 'SAVE' }, { title: 'ＳＡＶＥ' }] })),
      'STATE_CONFLICT',
    );
    const task = await existingTask(source.id, { title: 'Save' });
    const args = input(source.id, {
      expectedTasks: [{ id: task.id, version: 0 }],
      tasks: [{ title: 'SAVE' }],
    });
    fail(await call(args), 'STATE_CONFLICT');
    await f.db.tasks.update({ where: { id: task.id }, data: { status: 'cancelled', version: 1 } });
    expect(
      ok(await call({ ...args, expectedTasks: [{ id: task.id, version: 1 }] })).createdTasks,
    ).toHaveLength(1);
  });
  it('enforces terminal requirement and closed iteration rules without changing the requirement', async () => {
    const source = await requirement({ status: 'cancelled' });
    fail(await call(input(source.id)), 'STATE_CONFLICT');
    await f.db.requirements.update({ where: { id: source.id }, data: { status: 'done' } });
    fail(await call(input(source.id)), 'CONFIRMATION_REQUIRED');
    ok(await call(input(source.id, { confirmCompletedRequirement: true })));
    expect(await f.db.requirements.findUniqueOrThrow({ where: { id: source.id } })).toMatchObject({
      status: 'done',
      version: 0,
    });
    const iteration = await f.db.iterations.create({
      data: {
        id: newId(),
        code: fixtureCode('I'),
        tenantId: f.tenantId,
        projectId: f.projectId,
        name: 'Closed',
        status: 'done',
        plannedStartDate: new Date('2026-10-26'),
        plannedEndDate: new Date('2026-10-30'),
        createdBy: f.leader.userId,
      },
    });
    const closed = await requirement({ iterationId: iteration.id });
    fail(await call(input(closed.id)), 'STATE_CONFLICT');
  });
  it('refuses foreign scopes, archive/revocation and fields outside the planning contract', async () => {
    const source = await requirement();
    const args = input(source.id);
    fail(await call({ ...args, projectId: other.projectId }), 'NOT_FOUND');
    fail(await call({ ...args, requirementId: newId() }), 'NOT_FOUND');
    for (const extra of [
      { confirmed: true },
      { tenantId: other.tenantId },
      { tasks: [{ title: 'Bad assignee', assigneeId: f.leader.userId }] },
      { tasks: [{ title: 'Bad status', status: 'done' }] },
      { tasks: [{ title: 'Bad parent', parentTaskId: newId() }] },
      { tasks: [{ title: 'Bad scope', requirementId: newId() }] },
      { tasks: Array.from({ length: 9 }, (_, i) => ({ title: 'Overflow ' + i })) },
    ])
      fail(await call({ ...args, ...extra }));
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    try {
      fail(await call(args), 'PROJECT_ARCHIVED');
    } finally {
      await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
    }
    await f.db.projectMembers.update({
      where: { projectId_userId: { projectId: f.projectId, userId: f.member.userId } },
      data: { status: 'removed' },
    });
    try {
      fail(await call(args), 'NOT_FOUND');
    } finally {
      await f.db.projectMembers.update({
        where: { projectId_userId: { projectId: f.projectId, userId: f.member.userId } },
        data: { status: 'active' },
      });
    }
    expect(await f.db.tasks.count({ where: { requirementId: source.id } })).toBe(0);
  });
  it('rolls back tasks, events, notifications, audit and idempotency on a late batch failure', async () => {
    const source = await requirement();
    const tasks = f.app.get(TasksService),
      original = tasks.createInTransaction.bind(tasks);
    vi.spyOn(tasks, 'createInTransaction')
      .mockImplementationOnce(original)
      .mockRejectedValueOnce(new Error('Injected late task failure'));
    const beforeAudits = await f.db.auditLogs.count({ where: { tenantId: f.tenantId } });
    const beforeNotifications = await f.db.notifications.count({ where: { tenantId: f.tenantId } });
    const args = input(source.id, {
      tasks: [
        { title: 'First persisted then rolled back', assignment: 'me' },
        { title: 'Late failure' },
      ],
    });
    fail(await call(args), 'DEPENDENCY_UNAVAILABLE');
    expect(await f.db.tasks.count({ where: { requirementId: source.id } })).toBe(0);
    expect(await f.db.auditLogs.count({ where: { tenantId: f.tenantId } })).toBe(beforeAudits);
    expect(await f.db.notifications.count({ where: { tenantId: f.tenantId } })).toBe(
      beforeNotifications,
    );
    expect(
      await f.db.idempotencyKeys.count({
        where: { tenantId: f.tenantId, key: args.idempotencyKey },
      }),
    ).toBe(0);
    vi.restoreAllMocks();
    expect(ok(await call(args)).createdTasks).toHaveLength(2);
  });
  it('serializes simultaneous imports and allows same-key recovery without duplicate tasks', async () => {
    const source = await requirement();
    const args = input(source.id);
    const same = await Promise.all([call(args), call(args)]);
    expect(same.map((response) => ok(response).replayed).sort()).toEqual([false, true]);
    expect(await f.db.tasks.count({ where: { requirementId: source.id } })).toBe(1);
    const next = await requirement();
    const competing = await Promise.all([
      call(input(next.id, { tasks: [{ title: 'First candidate' }] })),
      call(input(next.id, { tasks: [{ title: 'Second candidate' }] })),
    ]);
    expect(
      competing.filter(
        (response) => envelope.parse(response.json<unknown>()).result.isError !== true,
      ),
    ).toHaveLength(1);
    const refused = competing.find(
      (response) => envelope.parse(response.json<unknown>()).result.isError === true,
    );
    if (!refused) throw new Error('Expected a source conflict');
    fail(refused, 'SOURCE_CHANGED');
  });
});
