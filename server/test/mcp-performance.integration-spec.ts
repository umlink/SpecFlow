import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import { AccessService } from '../src/modules/access/access.service.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { PrismaService } from '../src/infrastructure/database/prisma.service.js';
import { newId } from '../src/common/utils/id.js';
import { fixtureCode } from './support/business-code.js';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import { BusinessError } from '../src/common/errors/business-error.js';
import { DeveloperContextService } from '../src/modules/developer-access/developer-context.service.js';

let f: ScopedFixture;
let bearer: string;
let tokenId: string;
const requirementId = newId();
const taskIds = Array.from({ length: 20 }, () => newId());
beforeAll(async () => {
  f = await scopedFixture(undefined, { legacyMcp: true });
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  const created = await f.app
    .get(DeveloperTokensService)
    .create(f.member, f.tenantId, { name: 'perf' });
  bearer = created.token;
  tokenId = created.item.id;
  await f.db.requirements.create({
    data: {
      id: requirementId,
      code: fixtureCode('R'),
      tenantId: f.tenantId,
      projectId: f.projectId,
      title: 'MCP performance fixture',
      priority: 'P2',
      descriptionMd: 'Complete requirement context',
      acceptanceCriteriaMd: 'Keep acceptance criteria',
      createdBy: f.member.userId,
    },
  });
  await f.db.tasks.createMany({
    data: taskIds.map((id, index) => ({
      id,
      code: fixtureCode('T'),
      tenantId: f.tenantId,
      projectId: f.projectId,
      requirementId,
      title: `Related task ${index}`,
      priority: 'P2',
      assigneeId: f.member.userId,
      createdBy: f.member.userId,
    })),
  });
});
afterAll(async () => {
  vi.restoreAllMocks();
  if (f) {
    await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
    await f.cleanup();
  }
});
async function taskContext(extra: object = {}) {
  return rpc('get_task_context', { projectId: f.projectId, taskId: taskIds[0], ...extra });
}
async function rpc(name: string, args: object) {
  return f.app.inject({
    method: 'POST',
    url: '/api/mcp',
    headers: {
      authorization: `Bearer ${bearer}`,
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-11-25',
    },
    payload: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name,
        arguments: args,
      },
    },
  });
}
function context(body: string) {
  const envelope = z
    .object({
      result: z.object({
        isError: z.boolean().optional(),
        content: z.array(z.object({ text: z.string() })),
      }),
    })
    .parse(JSON.parse(body));
  expect(envelope.result.isError).not.toBe(true);
  const text = envelope.result.content[0]?.text;
  if (!text) throw new Error('Missing context');
  return z
    .object({
      data: z.object({
        task: z.looseObject({ id: z.string(), version: z.number() }),
        requirement: z.object({
          requirement: z.looseObject({ id: z.string(), acceptanceCriteriaMd: z.string() }),
          tasks: z.object({ items: z.array(z.object({ id: z.string() })) }).nullable(),
          relatedTasksIncluded: z.boolean().optional(),
          prds: z.unknown(),
          prototypes: z.unknown(),
          iteration: z.unknown(),
        }),
        availableActions: z.array(z.string()),
      }),
    })
    .parse(JSON.parse(text)).data;
}
describe('MCP read performance', () => {
  it('rejects pagination when related tasks were explicitly excluded', async () => {
    for (const paging of [{ taskLimit: 2 }, { taskCursor: 'unused-cursor' }]) {
      const response = await rpc('get_requirement_context', {
        projectId: f.projectId,
        requirementId,
        includeRelatedTasks: false,
        ...paging,
      });
      expect(response.body).toContain('"isError":true');
      expect(response.body).toContain('Task pagination requires includeRelatedTasks');
    }
  });
  it('retains the default task list when includeRelatedTasks is explicitly true', async () => {
    const response = await taskContext({ includeRelatedTasks: true });
    expect(context(response.body).requirement.tasks?.items).toHaveLength(20);
    expect(context(response.body).requirement.relatedTasksIncluded).toBe(true);
  });
  it('rechecks project membership before returning a composed response', async () => {
    const service = f.app.get(DeveloperContextService);
    const original = service.task.bind(service);
    const where = { projectId_userId: { projectId: f.projectId, userId: f.member.userId } };
    const read = vi.spyOn(service, 'task').mockImplementationOnce(async (...args) => {
      const data = await original(...args);
      await f.db.projectMembers.update({ where, data: { status: 'removed' } });
      return data;
    });
    try {
      const response = await taskContext({ includeRelatedTasks: false });
      expect(response.body).toContain('"isError":true');
      expect(response.body).not.toContain('MCP performance fixture');
    } finally {
      read.mockRestore();
      await f.db.projectMembers.update({ where, data: { status: 'active' } });
    }
  });
  it('preserves protected write authorization even when protect is false', async () => {
    const actor = await f.app.get(DeveloperTokensService).authenticate(`Bearer ${bearer}`);
    const query = vi.spyOn(f.app.get(PrismaService), '$queryRaw');
    try {
      await f.app
        .get(AccessService)
        .project(actor, f.tenantId, f.projectId, { write: true, protect: false });
      expect(query).toHaveBeenCalledTimes(8);
    } finally {
      query.mockRestore();
    }
  });
  it.each([
    'valid',
    'missing_account',
    'account_disabled',
    'account_version',
    'missing_token',
    'token_owner',
    'token_tenant',
    'token_version',
    'token_scope',
    'token_expired',
    'token_revoked',
    'wrong_tenant',
    'tenant_disabled',
    'member_disabled',
    'access_disabled',
    'project_missing',
    'project_removed',
    'archived',
  ])('matches protected PAT authorization and rejection priority: %s', async (scenario) => {
    const actor = await f.app.get(DeveloperTokensService).authenticate(`Bearer ${bearer}`);
    let projectId = f.projectId;
    let tenantId = f.tenantId;
    const tokenWhere = { id: tokenId };
    const memberWhere = { tenantId_userId: { tenantId: f.tenantId, userId: f.member.userId } };
    const projectWhere = { projectId_userId: { projectId: f.projectId, userId: f.member.userId } };
    const expected = ['valid', 'archived'].includes(scenario)
      ? 200
      : ['wrong_tenant', 'tenant_disabled', 'member_disabled', 'access_disabled'].includes(scenario)
        ? 403
        : ['project_missing', 'project_removed'].includes(scenario)
          ? 404
          : 401;
    const outcome = async (protect: boolean) => {
      try {
        return {
          status: 200,
          context: await f.app.get(AccessService).project(actor, tenantId, projectId, { protect }),
        };
      } catch (error: unknown) {
        if (!(error instanceof BusinessError)) throw error;
        return { status: error.getStatus(), error: error.getResponse() };
      }
    };
    try {
      switch (scenario) {
        case 'missing_account':
          actor.userId = newId();
          break;
        case 'account_disabled':
          await f.db.users.update({ where: { id: actor.userId }, data: { status: 'disabled' } });
          break;
        case 'account_version':
          actor.tokenVersion++;
          break;
        case 'missing_token':
          actor.personalTokenId = newId();
          break;
        case 'token_owner':
          actor.userId = f.leader.userId;
          break;
        case 'token_tenant':
          actor.tenantId = newId();
          break;
        case 'token_version':
          await f.db.personalAccessTokens.update({
            where: tokenWhere,
            data: { userTokenVersion: 1 },
          });
          break;
        case 'token_scope':
          await f.db.personalAccessTokens.update({ where: tokenWhere, data: { scope: 'invalid' } });
          break;
        case 'token_expired':
          await f.db.personalAccessTokens.update({
            where: tokenWhere,
            data: { expiresAt: new Date(0) },
          });
          break;
        case 'token_revoked':
          await f.db.personalAccessTokens.update({
            where: tokenWhere,
            data: { revokedAt: new Date() },
          });
          break;
        case 'wrong_tenant':
          tenantId = newId();
          break;
        case 'tenant_disabled':
          await f.db.tenants.update({ where: { id: tenantId }, data: { status: 'disabled' } });
          break;
        case 'member_disabled':
          await f.db.tenantMembers.update({ where: memberWhere, data: { status: 'disabled' } });
          break;
        case 'access_disabled':
          await f.db.tenantSettings.update({
            where: { tenantId },
            data: { developerAccessEnabled: false },
          });
          break;
        case 'project_missing':
          projectId = newId();
          break;
        case 'project_removed':
          await f.db.projectMembers.update({ where: projectWhere, data: { status: 'removed' } });
          break;
        case 'archived':
          await f.db.projects.update({ where: { id: projectId }, data: { status: 'archived' } });
          break;
      }
      // Colliding failures verify precedence, rather than only single-error cases.
      if (expected === 401 || expected === 403) projectId = newId();
      const actual = await outcome(false);
      expect(actual).toEqual(await outcome(true));
      expect(actual.status).toBe(expected);
    } finally {
      await f.db.personalAccessTokens.update({
        where: tokenWhere,
        data: {
          userTokenVersion: 0,
          scope: 'developer',
          revokedAt: null,
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
      await f.db.users.update({ where: { id: f.member.userId }, data: { status: 'active' } });
      await f.db.tenants.update({ where: { id: f.tenantId }, data: { status: 'active' } });
      await f.db.tenantMembers.update({ where: memberWhere, data: { status: 'active' } });
      await f.db.tenantSettings.update({
        where: { tenantId: f.tenantId },
        data: { developerAccessEnabled: true },
      });
      await f.db.projectMembers.update({ where: projectWhere, data: { status: 'active' } });
      await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
    }
  });
  it('measures real HTTP task context without logging credentials or content', async () => {
    const timings: number[] = [];
    let bytes = 0;
    for (let index = 0; index < 5; index++) {
      const start = performance.now();
      const response = await taskContext();
      timings.push(performance.now() - start);
      expect(response.statusCode).toBe(200);
      expect(context(response.body).requirement.tasks?.items).toHaveLength(20);
      bytes = Buffer.byteLength(response.body);
    }
    console.info('MCP_PERF', JSON.stringify({ mode: 'full', samplesMs: timings, bytes }));
  });
  it('authorizes an unprotected PAT project read with one database statement', async () => {
    const actor = await f.app.get(DeveloperTokensService).authenticate(`Bearer ${bearer}`);
    const query = vi.spyOn(f.app.get(PrismaService), '$queryRaw');
    try {
      const start = performance.now();
      const scope = await f.app.get(AccessService).project(actor, f.tenantId, f.projectId);
      console.info(
        'MCP_AUTH_PERF',
        JSON.stringify({ statements: query.mock.calls.length, ms: performance.now() - start }),
      );
      expect(scope.project.id).toBe(f.projectId);
      expect(query).toHaveBeenCalledTimes(1);
    } finally {
      query.mockRestore();
    }
  });
  it('omits sibling tasks explicitly while retaining task, requirement, criteria and actions', async () => {
    const full = await taskContext();
    const start = performance.now();
    const response = await taskContext({ includeRelatedTasks: false });
    const data = context(response.body);
    expect(data.task).toEqual(context(full.body).task);
    expect(data.requirement.requirement).toEqual(context(full.body).requirement.requirement);
    expect(data.requirement.prds).toEqual(context(full.body).requirement.prds);
    expect(data.requirement.prototypes).toEqual(context(full.body).requirement.prototypes);
    expect(data.requirement.iteration).toEqual(context(full.body).requirement.iteration);
    expect(data.availableActions).toEqual(context(full.body).availableActions);
    expect(data.requirement.tasks).toBeNull();
    expect(data.requirement.relatedTasksIncluded).toBe(false);
    expect(Buffer.byteLength(response.body)).toBeLessThan(Buffer.byteLength(full.body) / 2);
    console.info(
      'MCP_PERF',
      JSON.stringify({
        mode: 'without-related-tasks',
        ms: performance.now() - start,
        bytes: Buffer.byteLength(response.body),
      }),
    );
  });
});
