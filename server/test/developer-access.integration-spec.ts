import { FakeStorage } from './support/fake-storage.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { fixtureCode } from './support/business-code.js';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { newId } from '../src/common/utils/id.js';
import { WorkspaceService } from '../src/modules/workspace/workspace.service.js';
const storage = new FakeStorage();
let f: ScopedFixture;
let other: ScopedFixture;
let bearer: string;
let tokenId: string;
const secondProject = newId(),
  foreignProject = newId();
async function rpc(
  method: string,
  args?: object,
  token = bearer,
  extra: Record<string, string> = {},
) {
  return f.app.inject({
    method: 'POST',
    url: '/api/mcp',
    headers: {
      authorization: 'Bearer ' + token,
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-11-25',
      ...extra,
    },
    payload: { jsonrpc: '2.0', id: 1, method, ...(args ? { params: args } : {}) },
  });
}
async function call(name: string, args: object, token = bearer) {
  return rpc('tools/call', { name, arguments: args }, token);
}
/** Unwraps the MCP envelope so assertions read the business payload only. */
function toolData(response: { body: string }) {
  const envelope = z
    .object({
      result: z.object({ content: z.array(z.object({ text: z.string() })) }),
    })
    .parse(JSON.parse(response.body));
  const first = envelope.result.content[0];
  if (!first) throw new Error('MCP tool returned no text content');
  return z.object({ data: z.unknown() }).parse(JSON.parse(first.text)).data;
}
const discussionTypes = ['requirement', 'task', 'defect'] as const;
const discussionPage = z.object({
  items: z.array(z.object({ id: z.string() })),
  total: z.number(),
  pageInfo: z.object({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});
async function seedDiscussion(
  documentType: (typeof discussionTypes)[number],
  fixture = f,
  projectId = fixture.projectId,
) {
  const documentId = newId();
  const common = {
    id: documentId,
    tenantId: fixture.tenantId,
    projectId,
    title: 'Discussion scope',
    priority: 'P2',
    createdBy: fixture.leader.userId,
  };
  switch (documentType) {
    case 'requirement':
      await fixture.db.requirements.create({ data: { ...common, code: fixtureCode('R') } });
      break;
    case 'task':
      await fixture.db.tasks.create({ data: { ...common, code: fixtureCode('T') } });
      break;
    case 'defect':
      await fixture.db.defects.create({
        data: {
          ...common,
          code: fixtureCode('T').replace('-T-', '-D-'),
          reporterId: fixture.leader.userId,
        },
      });
      break;
  }
  const commentIds: string[] = [],
    historyIds: string[] = [];
  for (let i = 0; i < 2; i++) {
    const createdAt = new Date('2026-11-02T00:00:00Z');
    const commentId = newId(),
      historyId = newId();
    commentIds.push(commentId);
    historyIds.push(historyId);
    await fixture.db.comments.create({
      data: {
        id: commentId,
        tenantId: fixture.tenantId,
        projectId,
        documentType,
        documentId,
        authorId: fixture.leader.userId,
        bodyMd: 'Clarification ' + i,
        createdAt,
      },
    });
    const event = {
      id: historyId,
      tenantId: fixture.tenantId,
      actorId: fixture.leader.userId,
      createdAt,
    };
    switch (documentType) {
      case 'requirement':
        await fixture.db.requirementStatusHistory.create({
          data: { ...event, requirementId: documentId, fromStatus: 'confirmed', toStatus: 'draft' },
        });
        break;
      case 'task':
        await fixture.db.taskStatusHistory.create({
          data: {
            ...event,
            projectId,
            taskId: documentId,
            taskVersion: i,
            fromStatus: 'in_progress',
            toStatus: 'todo',
            metadata: {},
          },
        });
        break;
      case 'defect':
        await fixture.db.defectStatusHistories.create({
          data: {
            ...event,
            projectId,
            defectId: documentId,
            defectVersion: i,
            fromStatus: 'in_progress',
            toStatus: 'reported',
            reasonMd: 'Needs another reproduction',
            source: 'web',
          },
        });
        break;
    }
  }
  await fixture.db.comments.create({
    data: {
      id: newId(),
      tenantId: fixture.tenantId,
      projectId,
      documentType,
      documentId,
      authorId: fixture.leader.userId,
      bodyMd: 'Deleted private discussion',
      deletedAt: new Date(),
    },
  });
  return { projectId, documentType, documentId, commentIds, historyIds };
}
beforeAll(async () => {
  f = await scopedFixture(storage, { legacyMcp: true });
  other = await scopedFixture(undefined, { legacyMcp: true });
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  const created = await f.app
    .get(DeveloperTokensService)
    .create(f.member, f.tenantId, { name: 'integration' });
  bearer = created.token;
  tokenId = created.item.id;
  for (const id of [secondProject, foreignProject])
    await f.db.projects.create({
      data: {
        id,
        tenantId: f.tenantId,
        key: id.slice(-12),
        name: id === secondProject ? 'Second' : 'Forbidden',
        leaderId: f.leader.userId,
        createdBy: f.leader.userId,
      },
    });
  await f.db.projectMembers.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      projectId: secondProject,
      userId: f.member.userId,
      role: 'member',
      joinedAt: new Date(),
    },
  });
});
afterAll(async () => {
  if (f) {
    await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
    await f.db.requirementPreviewTickets.deleteMany({ where: { tenantId: f.tenantId } });
    await f.db.requirementResources.deleteMany({ where: { tenantId: f.tenantId } });
    await f.cleanup();
    await other?.cleanup();
  }
});
describe('organization personal tokens and MCP', () => {
  it('initializes through the real Fastify transport and advertises project, testing and defect tools', async () => {
    const init = await rpc('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'integration', version: '1' },
    });
    expect(init.statusCode, init.body).toBe(200);
    expect(init.json<{ result: { serverInfo: { name: string } } }>().result.serverInfo.name).toBe(
      'aiflow',
    );
    const tools = await rpc('tools/list');
    expect(tools.statusCode, tools.body).toBe(200);
    const names = tools
      .json<{ result: { tools: { name: string }[] } }>()
      .result.tools.map((t) => t.name);
    expect(names.sort()).toEqual(
      [
        'get_tenant_context',
        'create_requirement_tasks',
        'list_my_projects',
        'list_my_defects',
        'get_project_context',
        'get_defect_context',
        'get_requirement_context',
        'get_task_context',
        'list_comments',
        'list_status_history',
        'list_my_tasks',
        'list_defects',
        'list_requirements',
        'update_my_task_state',
        'complete_my_task',
        'update_my_defect_work',
        'report_my_defect_fix',
        'list_test_cases',
        'get_test_case',
        'get_test_run',
        'create_my_test_run',
        'claim_my_test_run',
        'heartbeat_my_test_run',
        'report_my_test_result',
        'finish_my_test_run',
        'cancel_my_test_run',
        'mark_my_test_case_unclear',
      ].sort(),
    );
  });
  it('advertises read tools accurately and marks lease renewal as a non-idempotent write', async () => {
    const response = await rpc('tools/list');
    const tools = z
      .object({
        result: z.object({
          tools: z.array(
            z.object({
              name: z.string(),
              annotations: z.object({ readOnlyHint: z.boolean(), idempotentHint: z.boolean() }),
            }),
          ),
        }),
      })
      .parse(response.json<unknown>()).result.tools;
    expect(tools).toHaveLength(27);
    expect(tools.filter((tool) => tool.annotations.readOnlyHint)).toHaveLength(15);
    expect(tools.find((tool) => tool.name === 'heartbeat_my_test_run')?.annotations).toMatchObject({
      readOnlyHint: false,
      idempotentHint: false,
    });
    for (const name of ['list_comments', 'list_status_history'])
      expect(tools.find((tool) => tool.name === name)?.annotations.readOnlyHint).toBe(true);
  });
  it('renews a real claimed lease through MCP and refuses ungranted, wrong-claim and expired writes', async () => {
    const requirementId = newId(),
      basisId = newId(),
      runId = newId(),
      claimId = newId();
    await f.db.requirements.create({
      data: {
        id: requirementId,
        code: fixtureCode('R'),
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: 'Heartbeat context',
        priority: 'P2',
        createdBy: f.member.userId,
      },
    });
    await f.db.testBasisSnapshots.create({
      data: {
        id: basisId,
        tenantId: f.tenantId,
        projectId: f.projectId,
        requirementId,
        seq: 1,
        basisHash: 'a'.repeat(64),
        snapshotJson: {},
        coverageIssuesJson: [],
        origin: 'manual',
        actorId: f.member.userId,
      },
    });
    const originalExpiry = new Date(Date.now() + 60_000);
    await f.db.testRuns.create({
      data: {
        id: runId,
        tenantId: f.tenantId,
        projectId: f.projectId,
        requirementId,
        basisId,
        channel: 'ai',
        origin: 'mcp',
        ownerId: f.member.userId,
        tokenId,
        createdBy: f.member.userId,
        contextJson: {},
        contextHash: 'a'.repeat(64),
        status: 'running',
        claimId,
        leaseExpiresAt: originalExpiry,
      },
    });
    const args = { projectId: f.projectId, runId, claimId };
    expect((await call('heartbeat_my_test_run', args)).body).toContain('FORBIDDEN');
    await f.db.personalAccessTokens.update({
      where: { id: tokenId },
      data: { allowTestExecution: true },
    });
    try {
      expect((await call('heartbeat_my_test_run', { ...args, claimId: newId() })).body).toContain(
        'LEASE_EXPIRED',
      );
      const renewed = await call('heartbeat_my_test_run', args);
      expect(renewed.body).not.toContain('"isError":true');
      expect(toolData(renewed)).toMatchObject({ leaseSeconds: 120, version: 0 });
      const row = await f.db.testRuns.findUniqueOrThrow({ where: { id: runId } });
      expect(row.leaseExpiresAt?.getTime()).toBeGreaterThan(originalExpiry.getTime());
      expect(row.status).toBe('running');
      await f.db.testRuns.update({ where: { id: runId }, data: { leaseExpiresAt: new Date(0) } });
      expect((await call('heartbeat_my_test_run', args)).body).toContain('LEASE_EXPIRED');
    } finally {
      await f.db.personalAccessTokens.update({
        where: { id: tokenId },
        data: { allowTestExecution: false },
      });
    }
  });
  it.each(discussionTypes)(
    'reads %s discussion/history on demand with stable pages and no writes',
    async (documentType) => {
      const { commentIds, historyIds, ...scope } = await seedDiscussion(documentType);
      const otherObject = await seedDiscussion(documentType);
      const commentCount = await f.db.comments.count({ where: { tenantId: f.tenantId } });
      const notificationCount = await f.db.notifications.count({ where: { tenantId: f.tenantId } });
      for (const [name, ids] of [
        ['list_comments', commentIds],
        ['list_status_history', historyIds],
      ] as const) {
        const firstResponse = await call(name, { ...scope, limit: 1 });
        expect(firstResponse.body).not.toContain('"isError":true');
        const first = discussionPage.parse(toolData(firstResponse));
        expect(first.total).toBe(2);
        expect(first.pageInfo.hasMore).toBe(true);
        const second = discussionPage.parse(
          toolData(
            await call(name, {
              ...scope,
              limit: 1,
              cursor: first.pageInfo.nextCursor,
            }),
          ),
        );
        expect(second.pageInfo).toEqual({ hasMore: false, nextCursor: null });
        expect([...first.items, ...second.items].map((row) => row.id)).toEqual(
          [...ids].sort().reverse(),
        );
        expect(
          (
            await call(name, {
              ...scope,
              documentId: otherObject.documentId,
              cursor: first.pageInfo.nextCursor,
            })
          ).body,
        ).toContain('"isError":true');
        const otherTool = name === 'list_comments' ? 'list_status_history' : 'list_comments';
        expect(
          (await call(otherTool, { ...scope, cursor: first.pageInfo.nextCursor })).body,
        ).toContain('"isError":true');
        expect(firstResponse.body).not.toContain('Deleted private discussion');
        expect(firstResponse.body).not.toContain(bearer);
        if (name === 'list_comments') {
          const comments = z
            .object({ items: z.array(z.object({ bodyMd: z.string() })) })
            .parse(toolData(firstResponse));
          expect(comments.items[0]?.bodyMd).toContain('Clarification');
          expect(toolData(firstResponse)).toMatchObject({
            items: [
              {
                author: { id: f.leader.userId },
                attachments: { mountIds: [] },
              },
            ],
          });
        } else if (documentType === 'defect') {
          expect(toolData(firstResponse)).toMatchObject({
            items: [
              {
                reasonMd: 'Needs another reproduction',
                resolution: null,
                source: 'web',
              },
            ],
          });
        }
      }
      expect(await f.db.comments.count({ where: { tenantId: f.tenantId } })).toBe(commentCount);
      expect(await f.db.notifications.count({ where: { tenantId: f.tenantId } })).toBe(
        notificationCount,
      );
      // Reading does not depend on assignment or project writeability.
      await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
      try {
        for (const name of ['list_comments', 'list_status_history'])
          expect(discussionPage.parse(toolData(await call(name, scope))).total).toBe(2);
      } finally {
        await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
      }
    },
  );
  it.each(discussionTypes)(
    'rejects %s reads outside the current object/project/organization and after revocation',
    async (documentType) => {
      const { projectId, documentId } = await seedDiscussion(documentType);
      const scope = { projectId, documentId, documentType };
      const foreign = await seedDiscussion(documentType, f, foreignProject);
      const crossTenant = await seedDiscussion(documentType, other);
      for (const name of ['list_comments', 'list_status_history']) {
        for (const args of [
          { ...scope, documentId: newId() },
          { ...scope, projectId: secondProject },
          { ...scope, projectId: foreign.projectId, documentId: foreign.documentId },
          { ...scope, projectId: crossTenant.projectId, documentId: crossTenant.documentId },
          { ...scope, documentId: crossTenant.documentId },
          { ...scope, documentType: 'iteration' },
          { ...scope, tenantId: other.tenantId },
          { ...scope, limit: 101 },
          { ...scope, cursor: 'invalid-cursor' },
        ]) {
          const response = await call(name, args);
          expect(response.body).toContain('"isError":true');
          expect(response.body).not.toContain('Clarification');
          expect(response.body).not.toContain('Needs another reproduction');
        }
      }
      await f.db.projectMembers.update({
        where: { projectId_userId: { projectId: f.projectId, userId: f.member.userId } },
        data: { status: 'removed' },
      });
      try {
        for (const name of ['list_comments', 'list_status_history'])
          expect((await call(name, scope)).body).toContain('"isError":true');
      } finally {
        await f.db.projectMembers.update({
          where: { projectId_userId: { projectId: f.projectId, userId: f.member.userId } },
          data: { status: 'active' },
        });
      }
    },
  );
  it('uses one token across joined organization projects and refuses nonmember projects', async () => {
    for (const projectId of [f.projectId, secondProject]) {
      const r = await call('get_project_context', { projectId });
      expect(r.statusCode, r.body).toBe(200);
      expect(r.body).toContain(projectId);
      expect(r.body).not.toContain('"isError":true');
    }
    const denied = await call('get_project_context', { projectId: foreignProject });
    expect(denied.body).toContain('"isError":true');
    const wrong = await call('get_project_context', { projectId: other.projectId });
    expect(wrong.body).toContain('"isError":true');
  });
  it('resolves the organization from the token alone and lists only readable projects', async () => {
    const scope = z
      .object({
        tenant: z.object({ id: z.string() }),
        userId: z.string(),
        token: z.object({ name: z.string(), allowTestExecution: z.boolean() }).nullable(),
        readableProjectCount: z.number().int(),
      })
      .parse(toolData(await call('get_tenant_context', {})));
    expect(scope).toMatchObject({
      tenant: { id: f.tenantId },
      userId: f.member.userId,
      token: { name: 'integration', allowTestExecution: false },
      readableProjectCount: 2,
    });

    const page = z
      .object({
        items: z.array(z.object({ id: z.string(), openTaskCount: z.number().int() })),
        total: z.number().int(),
      })
      .parse(toolData(await call('list_my_projects', {})));
    expect(page.items.map((item) => item.id).sort()).toEqual([f.projectId, secondProject].sort());
    expect(page.total).toBe(2);

    const archived = z
      .object({ items: z.array(z.object({ id: z.string() })) })
      .parse(toolData(await call('list_my_projects', { status: 'archived' })));
    expect(archived.items).toEqual([]);

    // Strict inputs: a caller-supplied project scope is rejected, not silently ignored.
    expect((await call('list_my_projects', { projectId: f.projectId })).body).toContain(
      '"isError":true',
    );
    expect((await call('get_tenant_context', { tenantId: other.tenantId })).body).toContain(
      '"isError":true',
    );
    // Another organization's projects stay invisible even though the token is valid.
    expect((await call('list_my_projects', {})).body).not.toContain(other.projectId);
  });
  it('lists the owner defects across readable projects without asking for a project', async () => {
    const makeDefect = async (projectId: string, status: string) => {
      const row = await f.db.defects.create({
        data: {
          id: newId(),
          code: 'DEF-' + newId().replaceAll('-', '').slice(0, 12),
          tenantId: f.tenantId,
          projectId,
          title: 'owner defect ' + status,
          reporterId: f.leader.userId,
          assigneeId: f.member.userId,
          createdBy: f.leader.userId,
          status,
        },
      });
      return row;
    };
    const open = await makeDefect(f.projectId, 'reported');
    const running = await makeDefect(secondProject, 'in_progress');
    const closed = await makeDefect(f.projectId, 'closed');
    const foreign = await makeDefect(foreignProject, 'reported');

    const page = z
      .object({
        items: z.array(
          z.object({
            id: z.string(),
            status: z.string(),
            projectKey: z.string().nullable(),
            projectName: z.string().nullable(),
          }),
        ),
        total: z.number().int(),
        statuses: z.array(z.string()),
      })
      .parse(toolData(await call('list_my_defects', {})));

    const ids = page.items.map((item) => item.id);
    expect(ids).toEqual(expect.arrayContaining([open.id, running.id]));
    expect(ids).not.toContain(closed.id);
    expect(ids).not.toContain(foreign.id);
    expect(page.statuses).toEqual(['reported', 'in_progress', 'waiting_design', 'reopened']);
    expect(page.items.every((item) => item.projectKey !== null)).toBe(true);

    const closedOnly = z
      .object({ items: z.array(z.object({ id: z.string() })) })
      .parse(toolData(await call('list_my_defects', { status: ['closed'] })));
    expect(closedOnly.items.map((item) => item.id)).toEqual([closed.id]);
  });
  it('does not grant the organization token normal REST access or allow injected scope', async () => {
    const anonymous = await f.app.inject({
      method: 'POST',
      url: '/api/mcp',
      payload: { jsonrpc: '2.0', id: 0, method: 'tools/list' },
    });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.headers['www-authenticate']).toContain('Bearer');
    const rest = await f.app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { authorization: 'Bearer ' + bearer },
    });
    expect(rest.statusCode).toBe(401);
    const injected = await call('get_project_context', {
      projectId: f.projectId,
      userId: f.leader.userId,
    });
    expect(injected.body).toContain('"isError":true');
    expect(
      (await rpc('tools/list', undefined, bearer, { origin: 'https://invalid.example' }))
        .statusCode,
    ).toBe(403);
    expect(
      (await rpc('tools/list', undefined, bearer, { host: 'invalid.example' })).statusCode,
    ).toBe(403);
    const get = await f.app.inject({
      method: 'GET',
      url: '/api/mcp',
      headers: { authorization: 'Bearer ' + bearer, accept: 'text/event-stream' },
    });
    expect(get.statusCode).toBe(405);
  });
  it('returns requirement current iteration independently of historical task assignment', async () => {
    const iteration = newId(),
      requirement = newId();
    await f.db.iterations.create({
      data: {
        id: iteration,
        code: 'SCOPED-I-900',
        tenantId: f.tenantId,
        projectId: f.projectId,
        name: 'Iteration',
        plannedStartDate: new Date('2026-10-26'),
        plannedEndDate: new Date('2026-10-30'),
        createdBy: f.leader.userId,
      },
    });
    await f.db.requirements.create({
      data: {
        id: requirement,
        code: 'SCOPED-R-900',
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: 'No tasks',
        priority: 'P2',
        iterationId: iteration,
        createdBy: f.leader.userId,
      },
    });
    const r = await call('list_requirements', { projectId: f.projectId, iterationId: iteration });
    expect(r.body).toContain(requirement);
    const read = await call('get_requirement_context', {
      projectId: f.projectId,
      requirementId: requirement,
    });
    expect(read.body).toContain('otherAttachmentsRead');
    expect(read.body).not.toContain('"isError":true');
  });
  it('pages every associated task, including other assignees, without widening the requirement scope', async () => {
    const requirementId = newId(),
      secondRequirementId = newId();
    for (const [index, id] of [requirementId, secondRequirementId].entries())
      await f.db.requirements.create({
        data: {
          id,
          code: fixtureCode('R'),
          tenantId: f.tenantId,
          projectId: f.projectId,
          title: 'Paged requirement ' + index,
          priority: 'P2',
          createdBy: f.leader.userId,
        },
      });
    const ids = [newId(), newId(), newId()];
    for (const id of ids)
      await f.db.tasks.create({
        data: {
          id,
          code: fixtureCode('T'),
          tenantId: f.tenantId,
          projectId: f.projectId,
          requirementId,
          title: 'Other assignee task',
          priority: 'P2',
          assigneeId: f.leader.userId,
          createdBy: f.leader.userId,
        },
      });
    const page = z.object({
      data: z.object({
        tasks: z.object({
          items: z.array(z.object({ id: z.string() })),
          pageInfo: z.object({ hasMore: z.boolean(), nextCursor: z.string().nullable() }),
        }),
      }),
    });
    const read = async (args: object) => {
      const response = await call('get_requirement_context', {
        projectId: f.projectId,
        requirementId,
        taskLimit: 2,
        ...args,
      });
      const content = z
        .object({ result: z.object({ content: z.array(z.object({ text: z.string() })) }) })
        .parse(response.json<unknown>()).result.content[0]?.text;
      if (!content) throw new Error('Missing MCP context');
      return page.parse(JSON.parse(content)).data.tasks;
    };
    const first = await read({});
    expect(first.items).toHaveLength(2);
    expect(first.pageInfo.hasMore).toBe(true);
    expect(first.pageInfo.nextCursor).not.toBeNull();
    const second = await read({ taskCursor: first.pageInfo.nextCursor });
    expect(second.items).toHaveLength(1);
    expect(second.pageInfo.hasMore).toBe(false);
    expect(new Set([...first.items, ...second.items].map((item) => item.id))).toEqual(new Set(ids));
    const moved = await call('get_requirement_context', {
      projectId: f.projectId,
      requirementId: secondRequirementId,
      taskCursor: first.pageInfo.nextCursor,
    });
    expect(moved.body).toContain('"isError":true');
  });
  it('filters only the token owner default tasks before paging and preserves active clarification work', async () => {
    const draft = newId();
    await f.db.requirements.create({
      data: {
        id: draft,
        code: 'SCOPED-R-901',
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: 'Draft',
        priority: 'P2',
        createdBy: f.leader.userId,
      },
    });
    const ids = [newId(), newId(), newId(), newId()];
    for (const [i, id] of ids.entries())
      await f.db.tasks.create({
        data: {
          id,
          code: 'SCOPED-T-' + (900 + i),
          tenantId: f.tenantId,
          projectId: f.projectId,
          title: 'Task ' + i,
          priority: 'P2',
          status: i === 2 ? 'in_progress' : 'todo',
          requirementId: i === 1 || i === 2 ? draft : null,
          assigneeId: i === 3 ? f.leader.userId : f.member.userId,
          createdBy: f.member.userId,
        },
      });
    const r = await call('list_my_tasks', { projectId: f.projectId, limit: 1 });
    const data = JSON.parse(
      r.json<{ result: { content: { text: string }[] } }>().result.content[0]?.text ?? '{}',
    ) as { data: { total: number; pageInfo: { nextCursor: string } } };
    expect(data.data.total).toBe(2);
    expect(data.data.pageInfo.nextCursor).toBeTruthy();
    const explicit = await call('list_my_tasks', { projectId: f.projectId, status: 'todo' });
    expect(explicit.body).toContain(ids[1]);
    expect(explicit.body).not.toContain(ids[3]);
    const archive = await f.db.projects.update({
      where: { id: f.projectId },
      data: { status: 'archived' },
    });
    const archived = await call('list_my_tasks', { projectId: archive.id });
    expect(archived.body).toContain('\\"total\\":0');
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
  });
  it('reads explicitly selected PRDs with source revision and rejects changed or wrong-kind files', async () => {
    const requirement = newId(),
      resource = newId(),
      attachment = newId();
    const storageKey = 'test/' + attachment;
    const bytes = Buffer.from('# PRD\n必须按当前需求归属筛选。');
    storage.objects.set(storageKey, bytes);
    await f.db.requirements.create({
      data: {
        id: requirement,
        code: 'SCOPED-R-902',
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: 'PRD',
        priority: 'P2',
        createdBy: f.member.userId,
      },
    });
    await f.db.attachments.create({
      data: {
        id: attachment,
        tenantId: f.tenantId,
        projectId: f.projectId,
        uploaderId: f.member.userId,
        storageKey,
        originalName: 'prd.md',
        mimeType: 'text/markdown',
        sizeBytes: bytes.length,
        status: 'active',
        purpose: 'requirement_prd',
        intendedRequirementId: requirement,
        uploadCompletedAt: new Date(),
      },
    });
    await f.db.requirementResources.create({
      data: {
        id: resource,
        tenantId: f.tenantId,
        projectId: f.projectId,
        requirementId: requirement,
        category: 'prd',
        nodeType: 'file',
        name: 'prd.md',
        normalizedName: 'prd.md',
        attachmentId: attachment,
        createdBy: f.member.userId,
        updatedBy: f.member.userId,
      },
    });
    await f.db.attachmentReferences.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        projectId: f.projectId,
        attachmentId: attachment,
        documentType: 'requirement_resource',
        documentId: resource,
        referenceType: 'mount',
        createdBy: f.member.userId,
      },
    });
    const args = { projectId: f.projectId, requirementId: requirement };
    const metadata = await call('get_requirement_context', args);
    expect(metadata.body).not.toContain('必须按当前需求归属筛选');
    const read = await call('get_requirement_context', {
      ...args,
      resourceId: resource,
      contentRevision: 1,
    });
    expect(read.body, read.body).toContain('必须按当前需求归属筛选');
    expect(read.body).toContain('sha256');
    await f.db.requirementResources.update({
      where: { id: resource },
      data: { contentRevision: 2 },
    });
    expect(
      (await call('get_requirement_context', { ...args, resourceId: resource, contentRevision: 1 }))
        .body,
    ).toContain('SOURCE_CHANGED');
    expect(
      (
        await call('get_requirement_context', {
          ...args,
          resourceId: resource,
          contentRevision: 2,
          tenantId: other.tenantId,
        })
      ).body,
    ).toContain('"isError":true');
    await f.db.requirementResources.update({
      where: { id: resource },
      data: { category: 'prototype' },
    });
    expect(
      (await call('get_requirement_context', { ...args, resourceId: resource, contentRevision: 2 }))
        .body,
    ).toContain('INVALID_FILE_TYPE');
    await f.db.requirementResources.delete({ where: { id: resource } });
    expect(
      (await call('get_requirement_context', { ...args, resourceId: resource, contentRevision: 2 }))
        .body,
    ).toContain('NOT_FOUND');
  });
  it('serves real HTTP initialization and an independent tool request without a session ID', async () => {
    await f.app.listen(0, '127.0.0.1');
    const url = (await f.app.getUrl()) + '/api/mcp';
    const headers = {
      authorization: 'Bearer ' + bearer,
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      'mcp-protocol-version': '2025-11-25',
    };
    const initialized = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 10,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'http-integration', version: '1' },
        },
      }),
    });
    expect(initialized.status).toBe(200);
    expect(await initialized.text()).toContain('aiflow');
    expect(initialized.headers.has('mcp-session-id')).toBe(false);
    const called = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 11,
        method: 'tools/call',
        params: { name: 'get_project_context', arguments: { projectId: secondProject } },
      }),
    });
    expect(called.status).toBe(200);
    expect(await called.text()).toContain(secondProject);
  });
  it('keeps the owner token readable while storing a hash for lookup and scoping lists', async () => {
    const row = await f.db.personalAccessTokens.findUniqueOrThrow({ where: { id: tokenId } });
    expect(row.tokenHash).not.toBe(bearer);
    expect(row.tokenHash).toHaveLength(64);
    expect(row.tokenValue).toBe(bearer);
    const service = f.app.get(DeveloperTokensService);
    const listed = await service.list(f.member, f.tenantId, { offset: 0, limit: 20 });
    // The owner reads the value back; the hash is never exposed.
    expect(JSON.stringify(listed)).toContain(bearer);
    expect(JSON.stringify(listed)).not.toContain(row.tokenHash);
    const others = await service.list(f.leader, f.tenantId, { offset: 0, limit: 20 });
    expect(JSON.stringify(others)).not.toContain(bearer);
    await service.revoke(f.leader, f.tenantId, tokenId);
    expect((await rpc('tools/list')).statusCode).toBe(200);
  });
  it('rechecks organization switch, project revocation, account version, expiry and token revocation', async () => {
    await f.db.tenantSettings.update({
      where: { tenantId: f.tenantId },
      data: { developerAccessEnabled: false },
    });
    expect((await rpc('tools/list')).statusCode).toBe(403);
    await f.db.tenantSettings.update({
      where: { tenantId: f.tenantId },
      data: { developerAccessEnabled: true },
    });
    await f.db.projectMembers.update({
      where: { projectId_userId: { projectId: f.projectId, userId: f.member.userId } },
      data: { status: 'removed' },
    });
    expect((await call('get_project_context', { projectId: f.projectId })).body).toContain(
      '"isError":true',
    );
    await f.db.projectMembers.update({
      where: { projectId_userId: { projectId: f.projectId, userId: f.member.userId } },
      data: { status: 'active' },
    });
    await f.db.users.update({ where: { id: f.member.userId }, data: { tokenVersion: 1 } });
    expect((await rpc('tools/list')).statusCode).toBe(401);
    await f.db.users.update({ where: { id: f.member.userId }, data: { tokenVersion: 0 } });
    await f.db.personalAccessTokens.update({
      where: { id: tokenId },
      data: { expiresAt: new Date(0) },
    });
    expect((await rpc('tools/list')).statusCode).toBe(401);
    await f.db.personalAccessTokens.update({
      where: { id: tokenId },
      data: { expiresAt: new Date(Date.now() + 86400000) },
    });
    await f.app.get(DeveloperTokensService).revoke(f.member, f.tenantId, tokenId);
    expect((await rpc('tools/list')).statusCode).toBe(401);
  });
  it('requires admin settings authority and enabled access before token creation', async () => {
    const settings = f.app.get(WorkspaceService);
    const current = await settings.settings(f.leader, f.tenantId);
    await expect(
      settings.updateSettings(f.member, f.tenantId, {
        version: current.version,
        developerAccessEnabled: false,
      }),
    ).rejects.toMatchObject({ status: 403 });
    await settings.updateSettings(f.leader, f.tenantId, {
      version: current.version,
      developerAccessEnabled: false,
    });
    await expect(
      f.app.get(DeveloperTokensService).create(f.member, f.tenantId, { name: 'disabled' }),
    ).rejects.toMatchObject({ status: 403 });
    const jwt = await f.app.get(AuthService).issueAccess(f.member, f.tenantId);
    expect(
      (
        await f.app.inject({
          method: 'GET',
          url: `/api/tenants/${f.tenantId}/developer-tokens`,
          headers: { authorization: 'Bearer ' + jwt.accessToken },
        })
      ).statusCode,
    ).toBe(200);
  });
});
