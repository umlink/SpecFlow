import { rawJson } from './support/envelope.js';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { newId } from '../src/common/utils/id.js';
import { fixtureCode } from './support/business-code.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { technicalPlanResponse } from '../src/modules/tasks/dto/task-technical-plans.dto.js';
import { requirementSyncResponse } from '../src/modules/developer-access/developer-requirement-sync.service.js';
import {
  sessionResponse,
  requirementContextResponse,
  taskContextResponse,
  myTasksResponse,
  availableIterationsResponse,
} from '../src/modules/developer-access/developer-rest.dto.js';

let f: ScopedFixture, other: ScopedFixture, pat: string, patId: string, access: string;
const sessionEnvelope = z.object({
  success: z.literal(true),
  code: z.literal(0),
  data: sessionResponse,
});
async function post(path: string, payload: object = {}, bearer = access) {
  return f.app.inject({
    method: 'POST',
    url: '/api/developer/' + path,
    headers: { authorization: 'Bearer ' + bearer },
    payload,
  });
}
async function exchange(bearer = pat) {
  const response = await post('token', {}, bearer);
  expect(response.statusCode, response.body).toBe(200);
  return sessionEnvelope.parse(rawJson<unknown>(response)).data;
}
beforeAll(async () => {
  f = await scopedFixture();
  other = await scopedFixture();
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  const created = await f.app
    .get(DeveloperTokensService)
    .create(f.member, f.tenantId, { name: 'SpecFlow' });
  pat = created.token;
  patId = created.item.id;
  access = (await exchange()).accessToken;
});
afterEach(async () => {
  await f.db.personalAccessTokens.update({
    where: { id: patId },
    data: { revokedAt: null, expiresAt: new Date(Date.now() + 30 * 86400000) },
  });
  await f.db.users.update({
    where: { id: f.member.userId },
    data: { tokenVersion: 0, status: 'active' },
  });
  await f.db.tenants.update({ where: { id: f.tenantId }, data: { status: 'active' } });
  await f.db.tenantMembers.updateMany({
    where: { tenantId: f.tenantId, userId: f.member.userId },
    data: { status: 'active' },
  });
  await f.db.projectMembers.updateMany({
    where: { tenantId: f.tenantId, projectId: f.projectId, userId: f.member.userId },
    data: { status: 'active' },
  });
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
});
afterAll(async () => {
  if (f) {
    await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
    await f.cleanup();
  }
  await other?.cleanup();
});

describe('SpecFlow dedicated developer REST', () => {
  it('checks project coding rules by version within the developer session scope', async () => {
    const path = 'projects/coding-rules/query';
    const query = (knownVersion?: number) => post(path, { projectId: f.projectId, knownVersion });
    expect((await query()).json()).toEqual({ version: 0, contentMd: '' });
    await f.request(f.leader, 'PATCH', '/coding-rules', { version: 0, contentMd: '# Rules' });
    expect((await query(0)).json()).toEqual({ version: 1, contentMd: '# Rules' });
    expect((await query(1)).json()).toEqual({ version: 1, contentMd: null });
    await f.request(f.leader, 'PATCH', '/coding-rules', { version: 1, contentMd: '' });
    expect((await query(1)).json()).toEqual({ version: 2, contentMd: '' });
    expect((await post(path, { projectId: other.projectId, knownVersion: 0 })).statusCode).toBe(
      404,
    );
  });

  it('syncs requirement sections independently and reauthorizes even on cache hits', async () => {
    const path = 'requirements/sync';
    const target = { projectId: f.projectId, requirementId: newId() };
    const base = {
      tenantId: f.tenantId,
      projectId: f.projectId,
      createdBy: f.leader.userId,
      priority: 'P2',
    };
    await f.db.requirements.create({
      data: {
        ...base,
        id: target.requirementId,
        code: fixtureCode('R'),
        title: 'Sync',
        descriptionMd: 'Original',
      },
    });
    const sync = async (known?: Partial<z.infer<typeof requirementSyncResponse>['current']>) => {
      const response = await post(path, { ...target, known });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.headers['cache-control']).toContain('no-store');
      return requirementSyncResponse.parse(response.json<unknown>());
    };
    const first = await sync();
    expect(first.changes).toMatchObject({
      requirement: { descriptionMd: 'Original', clarifications: [] },
      tasks: [],
      resources: [],
      codingRules: { version: first.current.codingRulesVersion },
    });
    expect(await sync(first.current)).toMatchObject({ changed: false, changes: {} });
    expect((await sync({ ...first.current, taskSetHash: undefined })).changes).toEqual({
      tasks: [],
    });
    const task = await f.db.tasks.create({
      data: {
        ...base,
        ...target,
        code: fixtureCode('T'),
        id: newId(),
        title: 'New task',
        assigneeId: f.member.userId,
      },
    });
    const added = await sync(first.current);
    expect(Object.keys(added.changes)).toEqual(['tasks']);
    expect(added.changes.tasks).toMatchObject([{ id: task.id, assigneeId: f.member.userId }]);
    await f.db.tasks.update({
      where: { id: task.id },
      data: { assigneeId: f.leader.userId },
    });
    const reassigned = await sync(added.current);
    expect(reassigned.changes.tasks).toMatchObject([{ id: task.id, assigneeId: f.leader.userId }]);
    await f.db.tasks.update({
      where: { id: task.id },
      data: { status: 'cancelled', version: { increment: 1 } },
    });
    const updated = await sync(reassigned.current);
    expect(updated.changes.tasks).toMatchObject([
      { id: task.id, assigneeId: f.leader.userId, status: 'cancelled' },
    ]);
    await f.db.tasks.update({ where: { id: task.id }, data: { requirementId: null } });
    expect((await sync(updated.current)).changes).toEqual({ tasks: [] });
    await f.db.requirements.update({
      where: { id: target.requirementId },
      data: {
        descriptionMd: null,
        version: { increment: 1 },
        contentChangeRevision: { increment: 1 },
      },
    });
    const cleared = await sync(first.current);
    expect(Object.keys(cleared.changes)).toEqual(['requirement']);
    expect(cleared.changes.requirement?.descriptionMd).toBeNull();
    expect(cleared.current.contentChangeRevision).toBe(1);
    await f.db.requirements.update({
      where: { id: target.requirementId },
      data: { contentChangeRevision: { increment: 1 } },
    });
    const revisionOnly = await sync(cleared.current);
    expect(revisionOnly).toMatchObject({
      changed: true,
      changes: {},
      current: { ...cleared.current, contentChangeRevision: 2 },
    });
    const ruleVersion = cleared.current.codingRulesVersion;
    const saved = await f.request(f.leader, 'PATCH', '/coding-rules', {
      version: ruleVersion,
      contentMd: 'Check the cache scope.',
    });
    expect(saved.statusCode).toBe(200);
    const rules = await sync(revisionOnly.current);
    expect(rules.changes).toEqual({
      codingRules: { version: ruleVersion + 1, contentMd: 'Check the cache scope.' },
    });
    await f.request(f.leader, 'PATCH', '/coding-rules', {
      version: ruleVersion + 1,
      contentMd: '',
    });
    const reset = await sync(rules.current);
    expect(reset.changes).toEqual({ codingRules: { version: ruleVersion + 2, contentMd: '' } });
    expect(
      (await post(path, { ...target, projectId: other.projectId, known: cleared.current }))
        .statusCode,
    ).toBe(404);
    expect((await post(path, { ...target, known: { taskSetHash: 'bad' } })).statusCode).toBe(400);
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    expect(await sync(reset.current)).toMatchObject({
      projectStatus: 'archived',
      changed: false,
      changes: {},
    });
    await f.db.projectMembers.updateMany({
      where: { projectId: f.projectId, userId: f.member.userId },
      data: { status: 'removed' },
    });
    expect((await post(path, { ...target, known: reset.current })).statusCode).toBe(404);
  });

  it('pages only selectable iterations with stable scoped cursors and blocks foreign projects', async () => {
    const plannedId = newId(),
      activeId = newId();
    const updatedAt = new Date('2026-11-11T00:00:00Z');
    for (const [id, status, index] of [
      [plannedId, 'not_started', 1],
      [activeId, 'in_development', 2],
      [newId(), 'published', 3],
    ] as const) {
      await f.db.iterations.create({
        data: {
          id,
          tenantId: f.tenantId,
          projectId: f.projectId,
          code: 'SCOPED-I-' + index,
          name: status + ' iteration',
          createdBy: f.leader.userId,
          status,
          plannedStartDate: new Date('2026-11-01'),
          plannedEndDate: new Date('2026-11-30'),
          updatedAt,
        },
      });
    }
    const first = await post('iterations/query', { projectId: f.projectId, limit: 1 });
    expect(first.statusCode, first.body).toBe(200);
    expect(first.headers['cache-control']).toContain('no-store');
    const page = availableIterationsResponse.parse(first.json<unknown>());
    expect(page.total).toBe(2);
    expect(page.items).toHaveLength(1);
    expect(page.pageInfo.hasMore).toBe(true);
    expect(page.pageInfo.nextCursor).toBeTypeOf('string');
    expect(page.readOnly).toBe(false);
    const second = await post('iterations/query', {
      projectId: f.projectId,
      limit: 1,
      cursor: page.pageInfo.nextCursor,
    });
    expect(second.statusCode, second.body).toBe(200);
    const next = availableIterationsResponse.parse(second.json<unknown>());
    expect(next.pageInfo).toEqual({ hasMore: false, nextCursor: null });
    expect(new Set([...page.items, ...next.items].map((row) => row.id))).toEqual(
      new Set([plannedId, activeId]),
    );
    expect(page.items[0]?.plannedStartDate).toBe('2026-11-01');
    expect((await post('iterations/query', { projectId: f.projectId, limit: 0 })).statusCode).toBe(
      400,
    );
    expect(
      (await post('iterations/query', { projectId: f.projectId, status: 'published' })).statusCode,
    ).toBe(400);
    expect(
      (
        await post('iterations/query', {
          projectId: f.projectId,
          limit: 2,
          cursor: page.pageInfo.nextCursor,
        })
      ).statusCode,
    ).toBe(400);
    expect((await post('iterations/query', { projectId: other.projectId })).statusCode).toBe(404);
  });

  it('rechecks iteration project access on every page and marks archived projects read-only', async () => {
    const outsider = await f.app
      .get(DeveloperTokensService)
      .create(f.outsider, f.tenantId, { name: 'No project access' });
    const outsiderSession = (await exchange(outsider.token)).accessToken;
    expect(
      (await post('iterations/query', { projectId: f.projectId }, outsiderSession)).statusCode,
    ).toBe(404);
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    const archived = await post('iterations/query', { projectId: f.projectId });
    expect(archived.statusCode, archived.body).toBe(200);
    expect(availableIterationsResponse.parse(archived.json<unknown>()).readOnly).toBe(true);
    await f.db.projectMembers.updateMany({
      where: { projectId: f.projectId, userId: f.member.userId },
      data: { status: 'removed' },
    });
    expect((await post('iterations/query', { projectId: f.projectId })).statusCode).toBe(404);
  });

  it('exchanges PAT for a short-lived, no-store developer JWT and rejects credential crossover', async () => {
    const issued = await exchange();
    expect(issued.expiresIn).toBeGreaterThan(880);
    expect(issued.expiresIn).toBeLessThanOrEqual(900);
    expect(issued.personalTokenId).toBe(patId);
    expect(issued.capabilities).toEqual(
      expect.arrayContaining(['requirementSync', 'taskContextSync', 'taskStatusScopes']),
    );
    expect((await post('context')).headers['cache-control']).toContain('no-store');
    expect((await post('context', {}, pat)).statusCode).toBe(401);
    expect((await post('token', { tenantId: other.tenantId }, pat)).statusCode).toBe(400);
    const web = (await f.app.get(AuthService).issueAccess(f.member, f.tenantId)).accessToken;
    expect((await post('context', {}, web)).statusCode).toBe(401);
    expect((await post('token', {}, web)).statusCode).toBe(401);
    const response = await f.app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { authorization: 'Bearer ' + access },
    });
    expect(response.statusCode).toBe(401);
    expect((await post('context', {}, 'invalid')).statusCode).toBe(401);
  });
  it('caps access expiry to PAT expiry and distinguishes a signed expired developer token', async () => {
    const deadline = new Date(Date.now() + 65000);
    await f.db.personalAccessTokens.update({ where: { id: patId }, data: { expiresAt: deadline } });
    const issued = await exchange();
    expect(issued.expiresIn).toBeLessThanOrEqual(65);
    expect(Date.parse(issued.expiresAt)).toBeLessThanOrEqual(deadline.getTime());
    const expired = await f.app.get(JwtService).signAsync(
      {
        sub: f.member.userId,
        tenantId: f.tenantId,
        patId,
        tokenVersion: 0,
        purpose: 'developer',
        exp: Math.floor(Date.now() / 1000) - 1,
      },
      {
        secret: f.app.get(ConfigService).get<string>('JWT_ACCESS_SECRET'),
        algorithm: 'HS256',
        issuer: 'aiflow',
        audience: 'aiflow-developer',
      },
    );
    const response = await post('context', {}, expired);
    expect(response.statusCode).toBe(401);
    expect(response.json<{ code: number }>().code).toBe(1002);
    await f.db.personalAccessTokens.update({
      where: { id: patId },
      data: { revokedAt: new Date() },
    });
    expect((await post('context', {}, expired)).json<{ code: number }>().code).toBe(1001);
  });
  it('rejects already issued tokens after PAT expiry/revocation, password version or account changes', async () => {
    for (const data of [{ revokedAt: new Date() }, { expiresAt: new Date(Date.now() - 1000) }]) {
      await f.db.personalAccessTokens.update({ where: { id: patId }, data });
      expect((await post('context')).statusCode).toBe(401);
      expect((await post('token', {}, pat)).statusCode).toBe(401);
      await f.db.personalAccessTokens.update({
        where: { id: patId },
        data: { revokedAt: null, expiresAt: new Date(Date.now() + 86400000) },
      });
    }
    await f.db.users.update({ where: { id: f.member.userId }, data: { tokenVersion: 1 } });
    expect((await post('context')).statusCode).toBe(401);
    await f.db.users.update({
      where: { id: f.member.userId },
      data: { tokenVersion: 0, status: 'disabled' },
    });
    expect((await post('context')).statusCode).toBe(401);
  });
  it('rechecks organization switch, organization and member status on every request', async () => {
    await f.db.tenantSettings.update({
      where: { tenantId: f.tenantId },
      data: { developerAccessEnabled: false },
    });
    expect((await post('context')).statusCode).toBe(403);
    await f.db.tenantSettings.update({
      where: { tenantId: f.tenantId },
      data: { developerAccessEnabled: true },
    });
    await f.db.tenantMembers.updateMany({
      where: { tenantId: f.tenantId, userId: f.member.userId },
      data: { status: 'disabled' },
    });
    expect((await post('context')).statusCode).toBe(403);
    await f.db.tenantMembers.updateMany({
      where: { tenantId: f.tenantId, userId: f.member.userId },
      data: { status: 'active' },
    });
    await f.db.tenants.update({ where: { id: f.tenantId }, data: { status: 'disabled' } });
    expect((await post('context')).statusCode).toBe(403);
  });
  it('keeps recommendations, explicit scopes and page cursors separate for my tasks', async () => {
    const base = {
      tenantId: f.tenantId,
      projectId: f.projectId,
      priority: 'P2' as const,
      createdBy: f.leader.userId,
    };
    const requirementId = newId();
    await f.db.requirements.create({
      data: { ...base, id: requirementId, code: fixtureCode('R'), title: 'Draft', status: 'draft' },
    });
    const statuses = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'] as const;
    const rows = statuses.map((status) => ({
      ...base,
      requirementId,
      id: newId(),
      code: fixtureCode('T'),
      title: status,
      status,
      assigneeId: f.member.userId,
    }));
    await f.db.tasks.createMany({
      data: [
        ...rows,
        {
          ...base,
          requirementId,
          id: newId(),
          code: fixtureCode('T'),
          title: 'Other',
          status: 'todo',
          assigneeId: f.leader.userId,
        },
      ],
    });
    const filters = { projectId: f.projectId, requirementId };
    const query = async (options: object) => {
      const response = await post('tasks/query', { ...filters, ...options });
      expect(response.statusCode, response.body).toBe(200);
      return myTasksResponse.parse(response.json<unknown>());
    };
    expect((await query({})).items.map((t) => t.status).sort()).toEqual(['blocked', 'in_progress']);
    expect((await query({ status: 'unfinished' })).items.map((t) => t.status).sort()).toEqual([
      'blocked',
      'in_progress',
      'todo',
    ]);
    const first = await query({ status: 'all', limit: 3 });
    expect(first.total).toBe(5);
    const cursor = first.pageInfo.nextCursor;
    expect(cursor).toBeTruthy();
    const second = await query({ status: 'all', limit: 3, cursor });
    expect([...first.items, ...second.items].map((t) => t.id).sort()).toEqual(
      rows.map((t) => t.id).sort(),
    );
    expect(
      (await post('tasks/query', { ...filters, status: 'unfinished', limit: 3, cursor }))
        .statusCode,
    ).toBe(400);
  });
  it('keeps cancelled parent tasks readable and replays plans without accepting revisions', async () => {
    const projectId = f.projectId;
    const parent = await f.db.requirements.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        projectId,
        code: fixtureCode('R'),
        title: 'Plan source',
        status: 'confirmed',
        priority: 'P2',
        createdBy: f.leader.userId,
      },
    });
    const task = await f.db.tasks.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        projectId,
        code: fixtureCode('T'),
        title: 'Delivery',
        status: 'in_progress',
        priority: 'P2',
        createdBy: f.leader.userId,
        requirementId: parent.id,
        assigneeId: f.member.userId,
      },
    });
    const target = { projectId, taskId: task.id };
    const query = await post('tasks/technical-plan/query', target);
    const plan = z.object({ data: technicalPlanResponse }).parse(rawJson<unknown>(query)).data;
    const input = {
      ...target,
      version: plan.taskVersion,
      contextHash: plan.contextHash,
      bodyMd: 'Verify the selected scope.',
      idempotencyKey: newId(),
    };
    const saved = await post('tasks/technical-plan', input);
    expect(saved.statusCode, saved.body).toBe(200);
    await f.db.requirements.update({
      where: { id: parent.id },
      data: { status: 'cancelled', version: { increment: 1 } },
    });
    const context = await post('tasks/context', target);
    expect(
      z.object({ data: taskContextResponse }).parse(rawJson<unknown>(context)).data
        .availableActions,
    ).toEqual(['update_my_task_state']);
    expect((await post('tasks/technical-plan', input)).statusCode).toBe(200);
    const revised = await post('tasks/technical-plan', {
      ...input,
      version: plan.taskVersion + 1,
      idempotencyKey: newId(),
      bodyMd: 'Changed scope.',
    });
    expect(revised.statusCode, revised.body).toBe(409);
    expect((await f.db.tasks.findUniqueOrThrow({ where: { id: task.id } })).version).toBe(
      plan.taskVersion + 1,
    );
  });
  it('reads scoped contexts, atomically imports and completes own task; token re-exchange keeps idempotency identity', async () => {
    const requirement = await f.db.requirements.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        projectId: f.projectId,
        code: fixtureCode('R'),
        title: 'SpecFlow requirement',
        status: 'confirmed',
        priority: 'P2',
        acceptanceCriteriaMd: '可持久化回读',
        createdBy: f.leader.userId,
      },
    });
    const ctx = await post('requirements/context', {
      projectId: f.projectId,
      requirementId: requirement.id,
    });
    expect(ctx.statusCode, ctx.body).toBe(200);
    const read = z.object({ data: requirementContextResponse }).parse(rawJson<unknown>(ctx)).data;
    expect(read.requirement.acceptanceCriteriaMd).toBe('可持久化回读');
    expect(read.tasks?.items).toEqual([]);
    const input = {
      projectId: f.projectId,
      requirementId: requirement.id,
      sourceVersion: read.requirement.version,
      treeVersion: read.prds.treeVersion,
      expectedTasks: [],
      tasks: [
        { estimateHours: '8', title: 'SpecFlow delivery', assignment: 'me' },
        { estimateHours: '4', title: 'Second atomic task' },
      ],
      idempotencyKey: newId(),
    };
    const imported = await post('requirements/tasks', input);
    expect(imported.statusCode, imported.body).toBe(200);
    const result = z
      .object({
        data: z.object({
          createdTasks: z.array(z.object({ id: z.string(), code: z.string() })),
          replayed: z.boolean(),
        }),
      })
      .parse(rawJson<unknown>(imported)).data;
    expect(result.createdTasks).toHaveLength(2);
    const renewed = (await exchange()).accessToken;
    expect(
      (await post('requirements/tasks', input, renewed)).json<{ replayed: boolean }>().replayed,
    ).toBe(true);
    expect(
      (await post('requirements/tasks', { ...input, idempotencyKey: newId() })).statusCode,
    ).toBe(409);
    const id = result.createdTasks[0]?.id;
    if (!id) throw new Error('Missing task');
    const task = await post('tasks/context', {
      projectId: f.projectId,
      taskId: id,
    });
    expect(task.statusCode, task.body).toBe(200);
    const context = z.object({ data: taskContextResponse }).parse(rawJson<unknown>(task)).data;
    expect(context.availableActions).toEqual(['update_my_task_state']);
    expect(context.requirement?.relatedTasksIncluded).toBe(false);
    expect(context.requirement?.tasks).toBeNull();
    expect(context).not.toHaveProperty('plan');
    expect(context).not.toHaveProperty('requirementHash');
    const target = { projectId: f.projectId, taskId: id };
    const readExecution = async (execution: object) => {
      const response = await post('tasks/context', { ...target, execution });
      expect(response.statusCode, response.body).toBe(200);
      return z.object({ data: taskContextResponse }).parse(rawJson<unknown>(response)).data;
    };
    const initial = await readExecution({ includePlan: true, includeCodingRules: true });
    expect(initial.requirement).toEqual(context.requirement);
    expect(initial.plan).toMatchObject({
      taskId: id,
      taskVersion: context.task.version,
      status: 'missing',
    });
    expect(initial.codingRules).toEqual(
      (await post('projects/coding-rules/query', { projectId: f.projectId })).json<unknown>(),
    );
    expect(initial.requirementHash).toMatch(/^[a-f0-9]{64}$/);
    const known = { knownRequirementHash: initial.requirementHash };
    const hit = await readExecution(known);
    expect(hit.requirementHash).toBe(initial.requirementHash);
    expect(hit.requirement).toBeNull();
    expect(hit.task.requirementId).toBe(input.requirementId);
    expect(hit).not.toHaveProperty('codingRules');
    expect(hit).not.toHaveProperty('plan');
    expect(
      (await post('tasks/context', { ...target, execution: { knownRequirementHash: 'invalid' } }))
        .statusCode,
    ).toBe(400);
    const unfinished = {
      projectId: f.projectId,
      requirementId: input.requirementId,
      status: 'unfinished',
    };
    const listIds = async (scope: object) => {
      const response = await post('tasks/query', scope);
      expect(response.statusCode).toBe(200);
      return response.json<{ items: { id: string }[] }>().items.map((item) => item.id);
    };
    expect(await listIds(unfinished)).toEqual([id]);
    const openQuestion = {
      id: newId(),
      question: '需要确认验收范围',
      source: 'development',
      raisedBy: f.member.userId,
      raisedAt: new Date().toISOString(),
      decision: null,
      confirmedBy: null,
      confirmedAt: null,
      prdVersion: null,
    };
    await f.db.requirements.update({
      where: { id: input.requirementId },
      data: { clarifications: [openQuestion] },
    });
    const changed = await readExecution(known);
    expect(changed.requirementHash).not.toBe(initial.requirementHash);
    expect(changed.requirement?.requirement.clarifications).toContainEqual(
      expect.objectContaining({ id: openQuestion.id }),
    );
    const myTasks = await post('tasks/query', { projectId: f.projectId });
    expect(
      myTasks
        .json<{ items: { id: string; needsClarification: boolean }[] }>()
        .items.find((item) => item.id === id)?.needsClarification,
    ).toBe(true);
    await f.db.requirements.update({
      where: { id: input.requirementId },
      data: { clarifications: [] },
    });
    const planRead = await post('tasks/technical-plan/query', {
      projectId: f.projectId,
      taskId: id,
    });
    const plan = z.object({ data: technicalPlanResponse }).parse(rawJson<unknown>(planRead)).data;
    const savedPlan = await post('tasks/technical-plan', {
      projectId: f.projectId,
      taskId: id,
      version: plan.taskVersion,
      contextHash: plan.contextHash,
      bodyMd: '# Technical execution plan\n\nImplement and verify persistence.',
      idempotencyKey: newId(),
    });
    expect(savedPlan.statusCode, savedPlan.body).toBe(200);
    const state = {
      projectId: f.projectId,
      taskId: id,
      expectedVersion: 1,
      requirementVersion: 0,
      idempotencyKey: newId(),
      to: 'in_progress',
    };
    expect((await post('tasks/state', state)).statusCode).toBe(200);
    const active = await readExecution({ ...known, includePlan: true });
    expect(active.plan).toMatchObject({ status: 'ready', taskVersion: active.task.version });
    expect(active.availableActions).toContain('complete_my_task');
    const started = await post('tasks/context', { projectId: f.projectId, taskId: id });
    expect(
      z.object({ data: taskContextResponse }).parse(rawJson<unknown>(started)).data
        .availableActions,
    ).toContain('complete_my_task');
    expect((await post('tasks/state', { ...state, idempotencyKey: newId() })).statusCode).toBe(409);
    const complete = {
      projectId: f.projectId,
      taskId: id,
      expectedVersion: 2,
      requirementVersion: 0,
      idempotencyKey: newId(),
      summary: 'Implemented and checked',
      checks: [{ name: 'Integration', status: 'passed', result: 'Persisted' }],
    };
    const completed = await post('tasks/complete', complete);
    expect(completed.statusCode, completed.body).toBe(200);
    expect(
      (await post('tasks/complete', complete, renewed)).json<{ replayed: boolean }>().replayed,
    ).toBe(true);
    const comments = await post('comments/query', {
      projectId: f.projectId,
      documentType: 'task',
      documentId: id,
    });
    expect(comments.statusCode, comments.body).toBe(200);
    expect(comments.json<{ items: unknown[] }>().items).toHaveLength(1);
    const history = await post('status-history/query', {
      projectId: f.projectId,
      documentType: 'task',
      documentId: id,
    });
    expect(history.statusCode, history.body).toBe(200);
    expect((await f.db.tasks.findUniqueOrThrow({ where: { id } })).status).toBe('done');
    expect(
      (await f.db.requirements.findUniqueOrThrow({ where: { id: requirement.id } })).status,
    ).toBe('confirmed');
    expect((await post('projects/query')).statusCode).toBe(200);
    expect(await listIds(unfinished)).toEqual([]);
    expect(await listIds({ ...unfinished, status: 'all' })).toEqual([id]);
    expect(await listIds({ projectId: f.projectId, requirementId: input.requirementId })).toEqual(
      [],
    );
    const lookup = { projectId: f.projectId, code: context.task.code };
    for (const [filter, expected] of [
      [lookup, [id]],
      [{ ...lookup, status: 'todo' }, []],
      [{ ...lookup, code: result.createdTasks[1]?.code }, []],
    ] as const) {
      const response = await post('tasks/query', filter);
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json<{ items: { id: string }[] }>().items.map((item) => item.id)).toEqual(
        expected,
      );
    }
    expect((await post('tasks/query', { projectId: f.projectId, status: 'done' })).statusCode).toBe(
      200,
    );
    expect(
      (await post('requirements/query', { projectId: f.projectId, code: requirement.code }))
        .statusCode,
    ).toBe(200);
    expect(
      (await post('tasks/context', { projectId: other.projectId, taskId: id })).statusCode,
    ).toBe(404);
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    expect((await readExecution(known)).readOnly).toBe(true);
    expect((await post('requirements/tasks', input)).statusCode).toBe(409);
    expect((await post('tasks/context', { projectId: f.projectId, taskId: id })).statusCode).toBe(
      200,
    );
    await f.db.projectMembers.updateMany({
      where: { projectId: f.projectId, userId: f.member.userId },
      data: { status: 'removed' },
    });
    expect((await post('tasks/context', { projectId: f.projectId, taskId: id })).statusCode).toBe(
      404,
    );
    expect(
      (await post('tasks/context', { ...target, execution: { ...known, includePlan: true } }))
        .statusCode,
    ).toBe(404);
    expect((await post('tasks/query', { ...unfinished, status: 'all' })).statusCode).toBe(404);
  });
});
