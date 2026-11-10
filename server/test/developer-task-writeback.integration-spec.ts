import { AuditService } from '../src/modules/audit/audit.service.js';
import { auditQuerySchema as auditQuery } from '../src/modules/audit/dto/audit.dto.js';
import { afterAll, beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { fixtureCode } from './support/business-code.js';
import { newId } from '../src/common/utils/id.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { CommentsService } from '../src/modules/comments/comments.service.js';
import { developerTaskCommit } from '../src/modules/developer-access/developer-task.dto.js';
import type { Actor } from '../src/modules/identity/actor.js';
let f: ScopedFixture, other: ScopedFixture, token: string, ownerToken: string;
const rpcResult = z.object({
  result: z.object({
    isError: z.boolean().optional(),
    content: z.array(z.object({ text: z.string() })),
  }),
});
const successSchema = z.object({
  data: developerTaskCommit.extend({ appliedVersion: z.number().int(), replayed: z.boolean() }),
});
const failureSchema = z.object({ code: z.string() });
async function rpc(name: string, args: object, bearer = token) {
  return f.app.inject({
    method: 'POST',
    url: '/api/mcp',
    headers: {
      authorization: 'Bearer ' + bearer,
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-11-25',
    },
    payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
  });
}
type Response = Awaited<ReturnType<typeof rpc>>;
function content(response: Response) {
  expect(response.statusCode, response.body).toBe(200);
  const result = rpcResult.parse(response.json<unknown>()).result;
  const text = result.content[0]?.text;
  if (!text) throw new Error('Missing tool content');
  const parsed: unknown = JSON.parse(text);
  return { result, parsed };
}
function ok(response: Response) {
  const { result, parsed } = content(response);
  expect(result.isError, JSON.stringify(parsed)).not.toBe(true);
  return successSchema.parse(parsed).data;
}
function fail(response: Response, code?: string) {
  if (!code) {
    expect(response.statusCode, response.body).toBe(200);
    expect(rpcResult.parse(response.json<unknown>()).result.isError).toBe(true);
    return;
  }
  const { result, parsed } = content(response);
  expect(result.isError, JSON.stringify(parsed)).toBe(true);
  expect(failureSchema.parse(parsed).code).toBe(code);
}
async function mint(actor: Actor, name = 'test') {
  return (await f.app.get(DeveloperTokensService).create(actor, f.tenantId, { name })).token;
}
async function task(extra: Partial<Prisma.TasksUncheckedCreateInput> = {}) {
  return f.db.tasks.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: fixtureCode('T'),
      title: 'Writeback',
      priority: 'P2',
      assigneeId: f.member.userId,
      createdBy: f.leader.userId,
      ...extra,
    },
  });
}
async function requirement(extra: Partial<Prisma.RequirementsUncheckedCreateInput> = {}) {
  return f.db.requirements.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: fixtureCode('R'),
      title: 'Requirement',
      priority: 'P2',
      status: 'confirmed',
      createdBy: f.leader.userId,
      ...extra,
    },
  });
}
function update(id: string, version = 0, extra: object = {}) {
  return {
    projectId: f.projectId,
    taskId: id,
    expectedVersion: version,
    to: 'in_progress',
    idempotencyKey: newId(),
    ...extra,
  };
}
function complete(id: string, version = 0, extra: object = {}) {
  return {
    projectId: f.projectId,
    taskId: id,
    expectedVersion: version,
    summary: 'Implemented and reviewed.',
    checks: [
      {
        name: 'unit',
        command: 'pnpm test',
        status: 'passed',
        result: 'Client ran the relevant tests.',
      },
    ],
    unverified: ['Native host acceptance pending.'],
    idempotencyKey: newId(),
    ...extra,
  };
}
async function assertUntouched(id: string) {
  const row = await f.db.tasks.findUniqueOrThrow({ where: { id } });
  expect(row.status).toBe('todo');
  expect(row.version).toBe(0);
  expect(await f.db.comments.count({ where: { tenantId: f.tenantId, documentId: id } })).toBe(0);
  expect(await f.db.taskStatusHistory.count({ where: { taskId: id } })).toBe(0);
  expect(await f.db.auditLogs.count({ where: { tenantId: f.tenantId, objectId: id } })).toBe(0);
  expect(await f.db.notifications.count({ where: { tenantId: f.tenantId, documentId: id } })).toBe(
    0,
  );
}
beforeAll(async () => {
  f = await scopedFixture(undefined, { legacyMcp: true });
  other = await scopedFixture(undefined, { legacyMcp: true });
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  token = await mint(f.member);
  ownerToken = await mint(f.leader);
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
describe('MCP own-task writes in real MySQL transactions', () => {
  it('updates states, replays the same key, and does not fabricate events for same-state updates', async () => {
    const row = await task(),
      args = update(row.id);
    const first = ok(await rpc('update_my_task_state', args));
    expect(first.task.status).toBe('in_progress');
    expect(first.task.version).toBe(1);
    expect(first.replayed).toBe(false);
    const replay = ok(await rpc('update_my_task_state', args));
    expect(replay.replayed).toBe(true);
    expect(replay.appliedVersion).toBe(1);
    const noChange = ok(await rpc('update_my_task_state', update(row.id, 1)));
    expect(noChange.task.version).toBe(1);
    expect(await f.db.taskStatusHistory.count({ where: { taskId: row.id } })).toBe(1);
    const audit = await f.db.auditLogs.findFirstOrThrow({
      where: { tenantId: f.tenantId, objectId: row.id, action: 'task.transition' },
    });
    expect(audit.metadata).toMatchObject({ source: 'developer_assistant' });
    const feed = await f.app
      .get(AuditService)
      .list(f.leader, f.tenantId, auditQuery.parse({ limit: 100, action: 'task.transition' }));
    expect(feed.items.find((item) => item.id === audit.id)?.metadata).toMatchObject({
      source: 'developer_assistant',
    });

    fail(await rpc('update_my_task_state', update(row.id, 1, { to: 'blocked' })));
    const blocked = ok(
      await rpc(
        'update_my_task_state',
        update(row.id, 1, { to: 'blocked', blockedReason: 'Waiting for integration' }),
      ),
    );
    expect(blocked.task.blockedReason).toBe('Waiting for integration');
    const unblocked = ok(await rpc('update_my_task_state', update(row.id, 2)));
    expect(unblocked.task.status).toBe('in_progress');
    expect(unblocked.task.blockedReason).toBe('Waiting for integration');
  });
  it('atomically completes with a literal client-reported comment, status history, notifications and audit', async () => {
    const parent = await requirement(),
      row = await task({ requirementId: parent.id });
    const result = ok(
      await rpc(
        'complete_my_task',
        complete(row.id, 0, {
          requirementVersion: 0,
          summary: `Fixed [@owner](aiflow-user:${f.leader.userId}) and <script>alert(1)</script>`,
          checks: [
            { name: 'integration', status: 'failed', result: 'Known unrelated failure' },
            { name: 'browser', status: 'not_run', result: 'Not executed' },
          ],
          clientName: 'integration-client',
        }),
      ),
    );
    expect(result.task.status).toBe('done');
    expect(result.commentId).toBeTruthy();
    const comment = await f.db.comments.findFirstOrThrow({
      where: { id: result.commentId ?? '', tenantId: f.tenantId },
    });
    expect(comment.authorId).toBe(f.member.userId);
    expect(comment.bodyMd).toContain('客户端自报');
    expect(comment.bodyMd).toContain('未运行');
    expect(await f.db.mentions.count({ where: { commentId: comment.id } })).toBe(0);
    expect(await f.db.taskStatusHistory.count({ where: { taskId: row.id } })).toBe(1);
    expect(
      await f.db.auditLogs.count({
        where: { tenantId: f.tenantId, objectId: row.id, action: 'task.transition' },
      }),
    ).toBe(1);
    expect(
      await f.db.auditLogs.count({
        where: { tenantId: f.tenantId, objectId: comment.id, action: 'comment.create' },
      }),
    ).toBe(1);
    expect(
      await f.db.notifications.count({
        where: {
          tenantId: f.tenantId,
          userId: f.leader.userId,
          documentId: { in: [row.id, comment.id] },
        },
      }),
    ).toBe(2);
    expect(
      await f.db.notifications.count({
        where: {
          tenantId: f.tenantId,
          userId: f.member.userId,
          documentId: { in: [row.id, comment.id] },
        },
      }),
    ).toBe(0);
    expect((await f.db.requirements.findUniqueOrThrow({ where: { id: parent.id } })).status).toBe(
      'confirmed',
    );
    expect(await f.db.timeEntries.count({ where: { tenantId: f.tenantId, taskId: row.id } })).toBe(
      0,
    );
  });
  it('concurrent identical completions create a single event and comment', async () => {
    const row = await task(),
      args = complete(row.id);
    const results = (
      await Promise.all([rpc('complete_my_task', args), rpc('complete_my_task', args)])
    ).map(ok);
    expect(results.map((r) => r.replayed).sort()).toEqual([false, true]);
    expect(results[0]?.commentId).toBe(results[1]?.commentId);
    expect(await f.db.comments.count({ where: { tenantId: f.tenantId, documentId: row.id } })).toBe(
      1,
    );
    expect(await f.db.taskStatusHistory.count({ where: { taskId: row.id } })).toBe(1);
  });
  it('concurrent different keys with one expected version permit only one completion', async () => {
    const row = await task();
    const responses = await Promise.all([
      rpc('complete_my_task', complete(row.id)),
      rpc('complete_my_task', complete(row.id)),
    ]);
    expect(
      responses.map((r) => rpcResult.parse(r.json<unknown>()).result.isError === true).sort(),
    ).toEqual([false, true]);
    expect(await f.db.comments.count({ where: { tenantId: f.tenantId, documentId: row.id } })).toBe(
      1,
    );
    expect(await f.db.taskStatusHistory.count({ where: { taskId: row.id } })).toBe(1);
  });
  it('rejects same-key changed parameters, task or connection token', async () => {
    const a = await task(),
      b = await task(),
      args = complete(a.id);
    ok(await rpc('complete_my_task', args));
    fail(
      await rpc('complete_my_task', { ...args, summary: 'Different summary' }),
      'IDEMPOTENCY_CONFLICT',
    );
    fail(await rpc('complete_my_task', { ...args, taskId: b.id }), 'IDEMPOTENCY_CONFLICT');
    const anotherToken = await mint(f.member, 'another');
    fail(await rpc('complete_my_task', args, anotherToken), 'IDEMPOTENCY_CONFLICT');
    await assertUntouched(b.id);
  });
  it('returns current state on old successful replay and refuses replay after reassignment', async () => {
    const row = await task(),
      args = complete(row.id);
    const original = ok(await rpc('complete_my_task', args));
    const reopened = await f.request(f.member, 'POST', `/tasks/${row.id}/reopen`, {
      version: 1,
      confirm: true,
    });
    expect(reopened.statusCode, reopened.body).toBe(200);
    const replay = ok(await rpc('complete_my_task', args));
    expect(replay.replayed).toBe(true);
    expect(replay.appliedVersion).toBe(1);
    expect(replay.task.status).toBe('todo');
    expect(replay.task.version).toBe(2);
    expect(replay.commentId).toBe(original.commentId);
    await f.db.tasks.update({
      where: { id: row.id },
      data: { assigneeId: f.leader.userId, version: { increment: 1 } },
    });
    fail(await rpc('complete_my_task', args), 'FORBIDDEN');
    expect(await f.db.comments.count({ where: { tenantId: f.tenantId, documentId: row.id } })).toBe(
      1,
    );
  });
  it('refuses other assignees even for organization owners and rejects cross-project or cross-tenant writes', async () => {
    const row = await task();
    fail(await rpc('complete_my_task', complete(row.id), ownerToken), 'FORBIDDEN');
    const foreign = await other.db.tasks.create({
      data: {
        id: newId(),
        tenantId: other.tenantId,
        projectId: other.projectId,
        code: fixtureCode('T'),
        title: 'Foreign',
        priority: 'P2',
        assigneeId: other.member.userId,
        createdBy: other.leader.userId,
      },
    });
    fail(
      await rpc('complete_my_task', complete(foreign.id, 0, { projectId: other.projectId })),
      'NOT_FOUND',
    );
    fail(await rpc('complete_my_task', complete(row.id, 0, { projectId: newId() })), 'NOT_FOUND');
    await assertUntouched(row.id);
  });
  it('rejects stale task/requirement versions and requires an associated requirement version', async () => {
    const parent = await requirement(),
      row = await task({ requirementId: parent.id });
    fail(await rpc('complete_my_task', complete(row.id)), 'FIELD_VALIDATION');
    fail(
      await rpc('complete_my_task', complete(row.id, 9, { requirementVersion: 0 })),
      'VERSION_CONFLICT',
    );
    await f.db.requirements.update({ where: { id: parent.id }, data: { version: 1 } });
    fail(
      await rpc('complete_my_task', complete(row.id, 0, { requirementVersion: 0 })),
      'VERSION_CONFLICT',
    );
    await assertUntouched(row.id);
  });
  it('validates selected PRD scope and content versions without cloud reads', async () => {
    const parent = await requirement(),
      row = await task({ requirementId: parent.id }),
      resource = newId(),
      attachment = newId();
    await f.db.attachments.create({
      data: {
        id: attachment,
        tenantId: f.tenantId,
        projectId: f.projectId,
        uploaderId: f.member.userId,
        storageKey: 'write-test/' + attachment,
        originalName: 'prd.md',
        mimeType: 'text/markdown',
        sizeBytes: 1,
        status: 'active',
        uploadCompletedAt: new Date(),
      },
    });
    await f.db.requirementResources.create({
      data: {
        id: resource,
        tenantId: f.tenantId,
        projectId: f.projectId,
        requirementId: parent.id,
        category: 'prd',
        nodeType: 'file',
        name: 'prd.md',
        normalizedName: 'prd.md',
        attachmentId: attachment,
        createdBy: f.member.userId,
        updatedBy: f.member.userId,
      },
    });
    fail(
      await rpc(
        'complete_my_task',
        complete(row.id, 0, {
          requirementVersion: 0,
          sources: [{ resourceId: resource, contentRevision: 2 }],
        }),
      ),
      'SOURCE_CHANGED',
    );
    fail(
      await rpc(
        'complete_my_task',
        complete(row.id, 0, {
          requirementVersion: 0,
          sources: [{ resourceId: newId(), contentRevision: 1 }],
        }),
      ),
      'SOURCE_CHANGED',
    );
    await assertUntouched(row.id);
    const result = ok(
      await rpc(
        'complete_my_task',
        complete(row.id, 0, {
          requirementVersion: 0,
          sources: [{ resourceId: resource, contentRevision: 1 }],
        }),
      ),
    );
    expect(result.task.status).toBe('done');
    const unrelated = await task();
    fail(
      await rpc(
        'complete_my_task',
        complete(unrelated.id, 0, { sources: [{ resourceId: resource, contentRevision: 1 }] }),
      ),
      'FIELD_VALIDATION',
    );
    await assertUntouched(unrelated.id);
  });
  it('preserves the closed carry-over exception and never offers reopen or cancel writes', async () => {
    const iteration = newId();
    await f.db.iterations.create({
      data: {
        id: iteration,
        tenantId: f.tenantId,
        projectId: f.projectId,
        code: fixtureCode('I'),
        name: 'Closed',
        plannedStartDate: new Date('2026-10-01'),
        plannedEndDate: new Date('2026-10-10'),
        status: 'completed',
        createdBy: f.leader.userId,
      },
    });
    const parent = await requirement({ status: 'done', iterationId: iteration }),
      row = await task({ requirementId: parent.id });
    fail(
      await rpc('complete_my_task', complete(row.id, 0, { requirementVersion: 0 })),
      'STATE_CONFLICT',
    );
    fail(
      await rpc('update_my_task_state', update(row.id, 0, { requirementVersion: 0 })),
      'STATE_CONFLICT',
    );
    await assertUntouched(row.id);
    fail(await rpc('update_my_task_state', update(row.id, 0, { to: 'cancelled' })));
    fail(await rpc('complete_my_task', { ...complete(row.id), confirmed: true }));
    const terminal = await task({ status: 'cancelled' });
    fail(await rpc('update_my_task_state', update(terminal.id)), 'STATE_CONFLICT');
  });
  it('rolls back completed status, comment, history, notifications, audit and idempotency on a late failure', async () => {
    const row = await task(),
      args = complete(row.id),
      comments = f.app.get(CommentsService),
      original = comments.createInTransaction.bind(comments);
    const spy = vi
      .spyOn(comments, 'createInTransaction')
      .mockImplementationOnce(async (...values) => {
        await original(...values);
        throw new Error('Injected after comment creation');
      });
    fail(await rpc('complete_my_task', args), 'DEPENDENCY_UNAVAILABLE');
    spy.mockRestore();
    await assertUntouched(row.id);
    expect(
      await f.db.idempotencyKeys.count({
        where: { tenantId: f.tenantId, userId: f.member.userId, key: args.idempotencyKey },
      }),
    ).toBe(0);
    ok(await rpc('complete_my_task', args));
    expect(await f.db.comments.count({ where: { tenantId: f.tenantId, documentId: row.id } })).toBe(
      1,
    );
  });
  it('serializes credential revocation after an authorized in-flight commit and rejects subsequent replay', async () => {
    const row = await task(),
      args = complete(row.id),
      tokens = f.app.get(DeveloperTokensService),
      local = await mint(f.member, 'revocation-race');
    const credential = await tokens.authenticate('Bearer ' + local);
    if (!credential.personalTokenId) throw new Error('No credential');
    let entered = () => {},
      release = () => {};
    const ready = new Promise<void>((resolve) => {
        entered = resolve;
      }),
      hold = new Promise<void>((resolve) => {
        release = resolve;
      });
    const comments = f.app.get(CommentsService),
      original = comments.createInTransaction.bind(comments);
    vi.spyOn(comments, 'createInTransaction').mockImplementationOnce(async (...values) => {
      const value = await original(...values);
      entered();
      await hold;
      return value;
    });
    const pending = rpc('complete_my_task', args, local);
    await ready;
    const revoked = tokens.revoke(f.member, f.tenantId, credential.personalTokenId);
    release();
    ok(await pending);
    await revoked;
    expect((await rpc('complete_my_task', args, local)).statusCode).toBe(401);
    expect(await f.db.comments.count({ where: { tenantId: f.tenantId, documentId: row.id } })).toBe(
      1,
    );
  });
  it('recovers a real HTTP completion whose client disconnects before receiving the commit result', async () => {
    await f.app.listen(0, '127.0.0.1');
    const url = (await f.app.getUrl()) + '/api/mcp',
      row = await task(),
      args = complete(row.id);
    const headers = {
      authorization: 'Bearer ' + token,
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      'mcp-protocol-version': '2025-11-25',
    };
    const payload = JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'complete_my_task', arguments: args },
    });
    let entered = () => {},
      release = () => {};
    const ready = new Promise<void>((resolve) => {
        entered = resolve;
      }),
      hold = new Promise<void>((resolve) => {
        release = resolve;
      });
    const comments = f.app.get(CommentsService),
      original = comments.createInTransaction.bind(comments);
    vi.spyOn(comments, 'createInTransaction').mockImplementationOnce(async (...values) => {
      const result = await original(...values);
      entered();
      await hold;
      return result;
    });
    const abort = new AbortController();
    const pending = fetch(url, {
      method: 'POST',
      headers,
      body: payload,
      signal: abort.signal,
    }).catch((error: unknown) => error);
    try {
      await ready;
      abort.abort();
    } finally {
      release();
    }
    await pending;
    let committed = false;
    for (let attempt = 0; attempt < 50; attempt++) {
      if ((await f.db.tasks.findUniqueOrThrow({ where: { id: row.id } })).status === 'done') {
        committed = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(committed).toBe(true);
    const replay = await fetch(url, { method: 'POST', headers, body: payload });
    expect(replay.status).toBe(200);
    const response: unknown = await replay.json();
    const result = rpcResult.parse(response).result;
    expect(result.isError).not.toBe(true);
    const json: unknown = JSON.parse(result.content[0]?.text ?? 'null');
    expect(successSchema.parse(json).data.replayed).toBe(true);
    expect(await f.db.comments.count({ where: { tenantId: f.tenantId, documentId: row.id } })).toBe(
      1,
    );
    expect(await f.db.taskStatusHistory.count({ where: { taskId: row.id } })).toBe(1);
  });
  it('rejects archived projects, revoked membership, expired credentials and disabled access without partial records', async () => {
    const row = await task();
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    fail(await rpc('complete_my_task', complete(row.id)), 'PROJECT_ARCHIVED');
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
    await f.db.projectMembers.update({
      where: { projectId_userId: { projectId: f.projectId, userId: f.member.userId } },
      data: { status: 'removed' },
    });
    fail(await rpc('complete_my_task', complete(row.id)), 'NOT_FOUND');
    await f.db.projectMembers.update({
      where: { projectId_userId: { projectId: f.projectId, userId: f.member.userId } },
      data: { status: 'active' },
    });
    const local = await mint(f.member, 'expired'),
      actor = await f.app.get(DeveloperTokensService).authenticate('Bearer ' + local);
    await f.db.personalAccessTokens.update({
      where: { id: actor.personalTokenId },
      data: { expiresAt: new Date(0) },
    });
    expect((await rpc('complete_my_task', complete(row.id), local)).statusCode).toBe(401);
    await f.db.tenantSettings.update({
      where: { tenantId: f.tenantId },
      data: { developerAccessEnabled: false },
    });
    expect((await rpc('complete_my_task', complete(row.id))).statusCode).toBe(403);
    await f.db.tenantSettings.update({
      where: { tenantId: f.tenantId },
      data: { developerAccessEnabled: true },
    });
    await assertUntouched(row.id);
  });
});
