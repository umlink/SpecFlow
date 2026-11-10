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
import {
  sessionResponse,
  requirementContextResponse,
  taskContextResponse,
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
  it('exchanges PAT for a short-lived, no-store developer JWT and rejects credential crossover', async () => {
    const issued = await exchange();
    expect(issued.expiresIn).toBeGreaterThan(880);
    expect(issued.expiresIn).toBeLessThanOrEqual(900);
    expect(issued.personalTokenId).toBe(patId);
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
      sourceVersion: 0,
      expectedTasks: [],
      tasks: [{ title: 'SpecFlow delivery', assignment: 'me' }, { title: 'Second atomic task' }],
      idempotencyKey: newId(),
    };
    const imported = await post('requirements/tasks', input);
    expect(imported.statusCode, imported.body).toBe(200);
    const result = z
      .object({
        data: z.object({
          createdTasks: z.array(z.object({ id: z.string() })),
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
      includeRelatedTasks: false,
    });
    expect(task.statusCode, task.body).toBe(200);
    expect(
      z.object({ data: taskContextResponse }).parse(rawJson<unknown>(task)).data.availableActions,
    ).toContain('complete_my_task');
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
  });
});
