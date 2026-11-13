import { cleanupRequirementSources } from './support/requirement-cleanup.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'node:crypto';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { validateEnvironment } from '../src/config/environment.js';
import { newId } from '../src/common/utils/id.js';
import { StorageProvider } from '../src/infrastructure/storage/storage.provider.js';
import { AiProvider } from '../src/infrastructure/ai/ai-provider.js';
import type { ProviderCall, ProviderResult } from '../src/infrastructure/ai/ai-provider.js';
import { AiRuntime } from '../src/infrastructure/ai/ai-runtime.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { ProjectsService } from '../src/modules/projects/projects.service.js';
import {
  resourceMutation,
  resourceTree,
  previewTicket,
  resourceMarkdown,
} from '../src/modules/requirements/dto/requirement-resources.dto.js';
import {
  analysisConversation,
  analysisMessageList,
  analysisRequest,
} from '../src/modules/ai/dto/requirement-analysis.dto.js';
import { attachmentSchema } from '../src/modules/attachments/dto/attachments.dto.js';
import { FakeStorage } from './support/fake-storage.js';
import { testDatabase } from './support/database.js';
import { fixtureCode } from './support/business-code.js';
import { breakdownResponse } from '../src/modules/ai/dto/breakdown.dto.js';
import { installEnvelopePayloadReader } from './support/envelope.js';

const db = testDatabase(),
  cloud = new FakeStorage(),
  tenantId = newId(),
  projectId = newId(),
  users = [newId(), newId(), newId()];
const owner = users[0] ?? '',
  member = users[1] ?? '',
  outsider = users[2] ?? '';
const tokens = new Map<string, string>();
let app: NestFastifyApplication;
const calls: ProviderCall[] = [];
let modelHandler: (call: ProviderCall) => Promise<ProviderResult> = () =>
  Promise.resolve({
    content: JSON.stringify({ answerMd: '需求分析结果', citations: [{ sourceId: 'brief' }] }),
    usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    httpStatus: 200,
  });
const prefix = `/api/tenants/${tenantId}/projects/${projectId}`;
function headers(user = owner) {
  return { authorization: 'Bearer ' + tokens.get(user), 'idempotency-key': newId() };
}
async function req() {
  const id = newId();
  await db.requirements.create({
    data: {
      id,
      tenantId,
      projectId,
      code: fixtureCode('R'),
      title: 'Requirement fixture',
      descriptionMd: '简要说明',
      acceptanceCriteriaMd:
        'AC_PROVIDER_SENTINEL: reject invalid input. ![private](https://acceptance-private.example.test/image.png)',
      priority: 'P2',
      createdBy: owner,
    },
  });
  return id;
}
async function upload(
  rid: string,
  category: 'prd' | 'prototype',
  body = '# PRD\n\nDetails',
  user = owner,
) {
  const boundary = 'resource-boundary',
    name = category === 'prd' ? 'test.md' : 'test.html',
    mime = category === 'prd' ? 'text/markdown' : 'text/html';
  const response = await app.inject({
    method: 'POST',
    url: `${prefix}/requirements/${rid}/resource-uploads?category=${category}`,
    headers: { ...headers(user), 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${mime}\r\n\r\n${body}\r\n--${boundary}--\r\n`,
    ),
  });
  expect(response.statusCode, response.body).toBe(200);
  return attachmentSchema.parse(response.json<unknown>());
}
async function tree(rid: string, category: 'prd' | 'prototype' = 'prd', user = owner) {
  const response = await app.inject({
    method: 'GET',
    url: `${prefix}/requirements/${rid}/resources?category=${category}`,
    headers: headers(user),
  });
  expect(response.statusCode, response.body).toBe(200);
  expect(response.headers['cache-control']).toBe('private, no-store');
  return resourceTree.parse(response.json<unknown>());
}
async function file(
  rid: string,
  category: 'prd' | 'prototype' = 'prd',
  body?: string,
  name?: string,
) {
  const attachment = await upload(rid, category, body);
  const current = await tree(rid, category);
  const response = await app.inject({
    method: 'POST',
    url: `${prefix}/requirements/${rid}/resources`,
    headers: headers(),
    payload: {
      category,
      nodeType: 'file',
      name: name ?? (category === 'prd' ? 'PRD' : 'HTML'),
      attachmentId: attachment.id,
      treeVersion: current.treeVersion,
    },
  });
  expect(response.statusCode, response.body).toBe(200);
  return resourceMutation.parse(response.json<unknown>());
}

beforeAll(async () => {
  const values = {
    ...validateEnvironment(process.env),
    REQUIREMENT_PREVIEW_ORIGIN: 'http://127.0.0.1:5174',
    AI_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  };
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(StorageProvider)
    .useValue(cloud)
    .overrideProvider(ConfigService)
    .useValue(new ConfigService(values))
    .overrideProvider(AiProvider)
    .useValue({
      complete: (call: ProviderCall) => {
        calls.push(call);
        return modelHandler(call);
      },
    })
    .compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await setupApp(app);
  installEnvelopePayloadReader(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  await db.users.createMany({
    data: users.map((id) => ({
      id,
      email: id + '@resources.test',
      username: id,
      displayName: 'Resource fixture',
      passwordHash: 'unused-fixture-hash',
    })),
  });
  await db.tenants.create({
    data: {
      id: tenantId,
      name: 'Resource fixture',
      slug: tenantId,
      status: 'active',
      ownerUserId: owner,
      activatedAt: new Date(),
    },
  });
  await db.tenantSettings.create({
    data: { tenantId, aiEnabled: true, aiMonthlyQuota: 1000000, notificationDefaults: {} },
  });
  await db.projects.create({
    data: {
      id: projectId,
      tenantId,
      key: 'RR' + tenantId.slice(-6),
      name: 'Resource fixture',
      leaderId: owner,
      createdBy: owner,
    },
  });
  for (const id of users) {
    await db.tenantMembers.create({
      data: {
        id: newId(),
        tenantId,
        userId: id,
        role: id === owner ? 'owner' : 'member',
        joinedAt: new Date(),
      },
    });
    if (id !== outsider)
      await db.projectMembers.create({
        data: {
          id: newId(),
          tenantId,
          projectId,
          userId: id,
          role: id === owner ? 'leader' : 'member',
          joinedAt: new Date(),
        },
      });
    const sid = newId();
    await db.refreshTokens.create({
      data: {
        id: newId(),
        userId: id,
        familyId: sid,
        tokenHash: randomBytes(32).toString('hex'),
        userTokenVersion: 0,
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    tokens.set(
      id,
      await new JwtService().signAsync(
        { sub: id, sid, tokenVersion: 0, tenantId },
        {
          secret: process.env.JWT_ACCESS_SECRET,
          algorithm: 'HS256',
          issuer: 'aiflow',
          audience: 'aiflow-web',
          expiresIn: 900,
        },
      ),
    );
  }
  const pid = newId();
  await db.aiProviders.create({
    data: {
      id: pid,
      tenantId,
      name: 'Fixture',
      baseUrl: 'https://model.example.test/v1',
      enabled: true,
      timeoutMs: 30000,
      ...app.get(AiRuntime).encrypt('test-only-key', tenantId, pid),
    },
  });
  await db.aiFeatureConfigs.create({
    data: {
      id: newId(),
      tenantId,
      feature: 'requirement_analysis',
      enabled: true,
      providerId: pid,
      model: 'fixture',
      contextTokens: 100000,
    },
  });
  await db.aiFeatureConfigs.create({
    data: {
      id: newId(),
      tenantId,
      feature: 'breakdown',
      enabled: true,
      providerId: pid,
      model: 'fixture',
      contextTokens: 100000,
    },
  });
});
afterAll(async () => {
  await app?.close();
  await db.$transaction(
    async (tx) => {
      const files = await tx.attachments.findMany({ where: { tenantId }, select: { id: true } });
      await tx.jobs.deleteMany({
        where: {
          dedupeKey: {
            in: files.flatMap((f) => ['attachment.temp.' + f.id, 'attachment.delete.' + f.id]),
          },
        },
      });
      await tx.requirementAiMessages.deleteMany({ where: { tenantId } });
      await tx.requirementAiConversations.deleteMany({ where: { tenantId } });
      await tx.requirementPreviewTickets.deleteMany({ where: { tenantId } });
      await tx.attachmentReferences.deleteMany({ where: { tenantId } });
      await tx.requirementResources.deleteMany({ where: { tenantId } });
      await tx.attachments.deleteMany({ where: { tenantId } });
      await tx.aiAttempts.deleteMany({ where: { tenantId } });
      await tx.aiRequests.deleteMany({ where: { tenantId } });
      await tx.aiUsageMonthly.deleteMany({ where: { tenantId } });
      await tx.aiFeatureConfigs.deleteMany({ where: { tenantId } });
      await tx.aiProviders.deleteMany({ where: { tenantId } });
      await tx.idempotencyKeys.deleteMany({ where: { tenantId } });
      await tx.auditLogs.deleteMany({ where: { tenantId } });
      await tx.notifications.deleteMany({ where: { tenantId } });
      await tx.taskStatusHistory.deleteMany({ where: { tenantId } });
      await tx.iterationScopeEvents.deleteMany({ where: { tenantId } });
      await tx.tasks.deleteMany({ where: { tenantId } });
      await cleanupRequirementSources(tx, { tenantId });
      await tx.requirements.deleteMany({ where: { tenantId } });
      await tx.projectMembers.deleteMany({ where: { tenantId } });
      await tx.projects.deleteMany({ where: { tenantId } });
      await tx.tenantSettings.deleteMany({ where: { tenantId } });
      await tx.tenantMembers.deleteMany({ where: { tenantId } });
      await tx.tenants.deleteMany({ where: { id: tenantId } });
      await tx.refreshTokens.deleteMany({ where: { userId: { in: users } } });
      await tx.users.deleteMany({ where: { id: { in: users } } });
    },
    { timeout: 20000 },
  );
  await db.$disconnect();
});

const incrementalDraft = {
  sourceIds: ['brief'],
  title: '新增异常处理',
  descriptionMd: '根据需求说明补齐异常路径与验收',
  priority: 'P2',
  estimateHours: null,
};
const chatMessage = [{ role: 'user', contentMd: '请根据当前资料拆解任务' }];
const incrementalAnswer = (drafts = [incrementalDraft]) => ({
  answerMd: '已根据当前资料评估覆盖并提出增量任务。',
  assessment: [
    {
      requirement: '异常流程',
      coverage: 'uncovered',
      taskIds: [],
      sourceIds: ['brief'],
      explanation: '需要补充异常处理任务',
    },
  ],
  questions: [],
  drafts,
});
const jsonModel = (value: unknown) =>
  Promise.resolve({
    content: JSON.stringify(value),
    usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    httpStatus: 200,
  });

describe('comprehensive incremental breakdown, real HTTP/MySQL', () => {
  it('reads only selected PRD, static prototype semantics and existing descriptions; unselected PRD edits do not invalidate confirmation', async () => {
    const rid = await req();
    const chosen = await file(rid, 'prd', '# SELECTED_PRD_SENTINEL');
    const omitted = await file(rid, 'prd', '# UNSELECTED_PRD_SENTINEL', 'Other PRD');
    await file(
      rid,
      'prototype',
      '<!doctype html><label>HTML_FIELD_SENTINEL<input required></label><script>NEVER_SEND_SCRIPT</script><img src="https://private.test/token">',
    );
    const tid = newId();
    await db.tasks.create({
      data: {
        id: tid,
        tenantId,
        projectId,
        requirementId: rid,
        code: fixtureCode('T'),
        title: 'Existing work',
        descriptionMd: 'TASK_DESCRIPTION_SENTINEL',
        priority: 'P2',
        createdBy: owner,
      },
    });
    const original = modelHandler,
      start = calls.length;
    modelHandler = () => jsonModel(incrementalAnswer());
    try {
      const response = await app.inject({
        method: 'POST',
        url: `${prefix}/requirements/${rid}/breakdown-requests`,
        headers: headers(),
        payload: {
          sourceVersion: 0,
          selectedPrds: [{ resourceId: chosen.node.id, contentRevision: 1 }],
          messages: chatMessage,
        },
      });
      expect(response.statusCode, response.body).toBe(200);
      const result = breakdownResponse.parse(response.json<unknown>());
      if (result.status !== 'success') throw new Error('Expected success');
      const input = calls[start]?.input ?? '';
      expect(input).toContain('SELECTED_PRD_SENTINEL');
      expect(input).toContain('HTML_FIELD_SENTINEL');
      expect(input).toContain('TASK_DESCRIPTION_SENTINEL');
      expect(input).toContain('AC_PROVIDER_SENTINEL');
      expect(input).not.toContain('acceptance-private.example.test');
      expect(input).not.toMatch(/UNSELECTED_PRD_SENTINEL|NEVER_SEND_SCRIPT|private.test/);
      expect(result.sources.map((s) => s.sourceId)).not.toContain(omitted.node.id);
      await db.requirementResources.update({
        where: { id: omitted.node.id },
        data: { contentRevision: { increment: 1 } },
      });
      const confirmed = await app.inject({
        method: 'POST',
        url: `${prefix}/requirements/${rid}/confirm-breakdown`,
        headers: headers(),
        payload: {
          requestId: result.requestId,
          sourceVersion: 0,
          tasks: result.drafts.map(({ title, descriptionMd, priority, estimateHours }) => ({
            title,
            descriptionMd,
            priority,
            estimateHours,
          })),
        },
      });
      expect(confirmed.statusCode, confirmed.body).toBe(200);
      expect(await db.tasks.count({ where: { requirementId: rid } })).toBe(2);
    } finally {
      modelHandler = original;
    }
  });
  it('allows zero incremental drafts and omits every PRD when none was selected', async () => {
    const rid = await req();
    await file(rid, 'prd', '# DO_NOT_INCLUDE_WITHOUT_SELECTION');
    const original = modelHandler,
      start = calls.length;
    modelHandler = () => jsonModel(incrementalAnswer([]));
    try {
      const response = await app.inject({
        method: 'POST',
        url: `${prefix}/requirements/${rid}/breakdown-requests`,
        headers: headers(),
        payload: { sourceVersion: 0, selectedPrds: [], messages: chatMessage },
      });
      expect(response.statusCode, response.body).toBe(200);
      const result = breakdownResponse.parse(response.json<unknown>());
      expect(result.status === 'success' && result.drafts.length).toBe(0);
      const forced = await app.inject({
        method: 'POST',
        url: `${prefix}/requirements/${rid}/confirm-breakdown`,
        headers: headers(),
        payload: {
          requestId: result.requestId,
          sourceVersion: 0,
          tasks: [
            { title: '不可凭空创建', descriptionMd: null, priority: 'P2', estimateHours: null },
          ],
        },
      });
      expect(forced.statusCode, forced.body).toBe(409);
      expect(calls[start]?.input).not.toContain('DO_NOT_INCLUDE_WITHOUT_SELECTION');
      expect(await db.tasks.count({ where: { requirementId: rid } })).toBe(0);
    } finally {
      modelHandler = original;
    }
  });
  it.each(['prd', 'task', 'prototype'] as const)(
    'rejects old drafts after a %s change',
    async (kind) => {
      const rid = await req(),
        chosen = await file(rid),
        prototype = await file(rid, 'prototype', '<!doctype html><p>UI</p>');
      const tid = newId();
      await db.tasks.create({
        data: {
          id: tid,
          tenantId,
          projectId,
          requirementId: rid,
          code: fixtureCode('T'),
          title: 'Existing',
          priority: 'P2',
          createdBy: owner,
        },
      });
      const original = modelHandler;
      modelHandler = () => jsonModel(incrementalAnswer());
      try {
        const response = await app.inject({
          method: 'POST',
          url: `${prefix}/requirements/${rid}/breakdown-requests`,
          headers: headers(),
          payload: {
            sourceVersion: 0,
            selectedPrds: [{ resourceId: chosen.node.id, contentRevision: 1 }],
            messages: chatMessage,
          },
        });
        expect(response.statusCode, response.body).toBe(200);
        const result = breakdownResponse.parse(response.json<unknown>());
        if (result.status !== 'success') throw new Error('Expected success');
        if (kind === 'task')
          await db.tasks.update({
            where: { id: tid },
            data: { descriptionMd: 'Changed description', version: { increment: 1 } },
          });
        else
          await db.requirementResources.update({
            where: { id: kind === 'prd' ? chosen.node.id : prototype.node.id },
            data: { contentRevision: { increment: 1 } },
          });
        const confirmed = await app.inject({
          method: 'POST',
          url: `${prefix}/requirements/${rid}/confirm-breakdown`,
          headers: headers(),
          payload: {
            requestId: result.requestId,
            sourceVersion: 0,
            tasks: result.drafts.map(({ title, descriptionMd, priority, estimateHours }) => ({
              title,
              descriptionMd,
              priority,
              estimateHours,
            })),
          },
        });
        expect(confirmed.statusCode, confirmed.body).toBe(409);
        expect(await db.tasks.count({ where: { requirementId: rid } })).toBe(1);
      } finally {
        modelHandler = original;
      }
    },
  );
  it('serializes two confirmations of the same task-set snapshot and preserves same-key replay', async () => {
    const rid = await req(),
      original = modelHandler;
    modelHandler = () => jsonModel(incrementalAnswer());
    try {
      const generated = [];
      for (let i = 0; i < 2; i++) {
        const response = await app.inject({
          method: 'POST',
          url: `${prefix}/requirements/${rid}/breakdown-requests`,
          headers: headers(),
          payload: { sourceVersion: 0, messages: chatMessage },
        });
        expect(response.statusCode, response.body).toBe(200);
        const parsed = breakdownResponse.parse(response.json<unknown>());
        if (parsed.status !== 'success') throw new Error('Expected success');
        generated.push(parsed);
      }
      const commands = generated.map((r) => ({
        method: 'POST' as const,
        url: `${prefix}/requirements/${rid}/confirm-breakdown`,
        headers: headers(),
        payload: {
          requestId: r.requestId,
          sourceVersion: 0,
          tasks: r.drafts.map(({ title, descriptionMd, priority, estimateHours }) => ({
            title,
            descriptionMd,
            priority,
            estimateHours,
          })),
        },
      }));
      const responses = await Promise.all(commands.map((command) => app.inject(command)));
      expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409]);
      const winner = commands[responses.findIndex((r) => r.statusCode === 200)];
      if (!winner) throw new Error('Missing successful command');
      expect((await app.inject(winner)).statusCode).toBe(200);
      expect(await db.tasks.count({ where: { requirementId: rid } })).toBe(1);
    } finally {
      modelHandler = original;
    }
  });
  it.each(['assessment', 'draft'] as const)(
    'rejects fabricated %s sources before returning successful drafts',
    async (where) => {
      const rid = await req(),
        original = modelHandler;
      modelHandler = () =>
        jsonModel(
          where === 'draft'
            ? {
                ...incrementalAnswer(),
                drafts: [{ ...incrementalDraft, sourceIds: ['fabricated-source'] }],
              }
            : {
                ...incrementalAnswer(),
                assessment: [
                  { ...incrementalAnswer().assessment[0], sourceIds: ['fabricated-source'] },
                ],
              },
        );
      try {
        const response = await app.inject({
          method: 'POST',
          url: `${prefix}/requirements/${rid}/breakdown-requests`,
          headers: headers(),
          payload: { sourceVersion: 0, messages: chatMessage },
        });
        expect(response.statusCode, response.body).toBe(502);
        expect(await db.tasks.count({ where: { requirementId: rid } })).toBe(0);
      } finally {
        modelHandler = original;
      }
    },
  );
});

describe('requirement resources, real HTTP/MySQL; storage and model boundaries replaced', () => {
  it('uploads and reads PRD; rejects same-name concurrent writes and cross-demand mounting', async () => {
    const rid = await req(),
      created = await file(rid);
    const response = await app.inject({
      method: 'GET',
      url: `${prefix}/requirements/${rid}/resources/${created.node.id}/markdown`,
      headers: headers(),
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(resourceMarkdown.parse(response.json<unknown>()).headings[0]?.id).toBe('line-1');
    const current = await tree(rid);
    const payload = {
      category: 'prd',
      nodeType: 'folder',
      name: 'folder',
      treeVersion: current.treeVersion,
    };
    const results = await Promise.all(
      [1, 2].map(() =>
        app.inject({
          method: 'POST',
          url: `${prefix}/requirements/${rid}/resources`,
          headers: headers(),
          payload,
        }),
      ),
    );
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const other = await req();
    const temp = await upload(rid, 'prd');
    const wrong = await app.inject({
      method: 'POST',
      url: `${prefix}/requirements/${other}/resources`,
      headers: headers(),
      payload: {
        category: 'prd',
        nodeType: 'file',
        name: 'wrong',
        attachmentId: temp.id,
        treeVersion: 0,
      },
    });
    expect(wrong.statusCode).toBe(409);
    const ordinary = await app.inject({
      method: 'PATCH',
      url: `${prefix}/requirements/${rid}`,
      headers: headers(),
      payload: { version: 0, attachments: { mountIds: [created.node.attachmentId] } },
    });
    expect(ordinary.statusCode).toBe(400);
  });
  it('keeps idempotent creates and disallows non-uploader replacement and non-member reads', async () => {
    const rid = await req(),
      temp = await upload(rid, 'prd'),
      key = newId(),
      payload = {
        category: 'prd',
        nodeType: 'file',
        name: 'same',
        attachmentId: temp.id,
        treeVersion: 0,
      };
    const send = () =>
      app.inject({
        method: 'POST',
        url: `${prefix}/requirements/${rid}/resources`,
        headers: { ...headers(), 'idempotency-key': key },
        payload,
      });
    const first = resourceMutation.parse((await send()).json<unknown>());
    const replay = await send();
    expect(replay.statusCode, replay.body).toBe(200);
    expect(resourceMutation.parse(replay.json<unknown>()).node.id).toBe(first.node.id);
    const replacement = await upload(rid, 'prd', '# New', member);
    const denied = await app.inject({
      method: 'POST',
      url: `${prefix}/requirements/${rid}/resources/${first.node.id}/replace`,
      headers: headers(member),
      payload: { version: 1, treeVersion: 1, attachmentId: replacement.id },
    });
    expect(denied.statusCode).toBe(403);
    const hidden = await app.inject({
      method: 'GET',
      url: `${prefix}/requirements/${rid}/resources?category=prd`,
      headers: headers(outsider),
    });
    expect([403, 404]).toContain(hidden.statusCode);
  });
  it('runs HTML only through isolated host, consumes ticket once, and rechecks source and session', async () => {
    const rid = await req(),
      created = await file(
        rid,
        'prototype',
        '<!doctype html><html><button onclick="this.textContent=\'ok\'">click</button></html>',
      );
    const ticketResponse = await app.inject({
      method: 'POST',
      url: `${prefix}/requirements/${rid}/resources/${created.node.id}/preview-tickets`,
      headers: headers(),
      payload: { contentRevision: 1 },
    });
    expect(ticketResponse.statusCode, ticketResponse.body).toBe(200);
    const ticket = previewTicket.parse(ticketResponse.json<unknown>());
    const render = () =>
      app.inject({
        method: 'POST',
        url: '/api/requirement-preview/render',
        headers: {
          host: '127.0.0.1:5174',
          origin: 'http://127.0.0.1:5173',
          'content-type': 'application/x-www-form-urlencoded',
        },
        payload: new URLSearchParams({ ticket: ticket.ticket }).toString(),
      });
    const first = await render();
    expect(first.statusCode, first.body).toBe(200);
    expect(first.headers['content-security-policy']).toContain('sandbox allow-scripts');
    expect(first.headers['x-frame-options']).toBeUndefined();
    expect((await render()).statusCode).toBe(403);
    const raw = await app.inject({
      method: 'GET',
      url: `${prefix}/requirements/${rid}/resources/${created.node.id}/download`,
      headers: headers(),
    });
    expect(raw.headers['content-disposition']).toContain('attachment;');
    const invalidHost = await app.inject({
      method: 'POST',
      url: '/api/requirement-preview/render',
      headers: {
        host: '127.0.0.1:5173',
        origin: 'http://127.0.0.1:5173',
        'content-type': 'application/x-www-form-urlencoded',
      },
      payload: 'ticket=' + ticket.ticket,
    });
    expect(invalidHost.statusCode).toBe(403);
  });
  it('persists private AI turns and sources, replays without another model call, excludes unselected docs', async () => {
    const rid = await req(),
      created = await file(rid, 'prd', '# Rules\nSelected rules');
    const extra = await upload(rid, 'prd', '# Private\nUNSELECTED_SENTINEL');
    await app.inject({
      method: 'POST',
      url: `${prefix}/requirements/${rid}/resources`,
      headers: headers(),
      payload: {
        category: 'prd',
        nodeType: 'file',
        name: 'Other',
        attachmentId: extra.id,
        treeVersion: 1,
      },
    });
    const convResponse = await app.inject({
      method: 'POST',
      url: `${prefix}/requirements/${rid}/analysis-conversations`,
      headers: headers(),
      payload: {},
    });
    expect(convResponse.statusCode, convResponse.body).toBe(200);
    const conv = analysisConversation.parse(convResponse.json<unknown>()),
      start = calls.length,
      key = newId();
    const payload = {
      conversationVersion: conv.version,
      question: '请概括选中的需求',
      context: {
        mode: 'selected',
        requirementVersion: 0,
        prdVersion: 2,
        documents: [{ resourceId: created.node.id, contentRevision: 1 }],
      },
    };
    const send = () =>
      app.inject({
        method: 'POST',
        url: `${prefix}/requirements/${rid}/analysis-conversations/${conv.id}/messages`,
        headers: { ...headers(), 'idempotency-key': key },
        payload,
      });
    const first = await send();
    expect(first.statusCode, first.body).toBe(200);
    const result = analysisRequest.parse(first.json<unknown>());
    expect(result.status).toBe('success');
    expect(calls.at(-1)?.input).not.toContain('UNSELECTED_SENTINEL');
    expect(calls.at(-1)?.input).toContain('AC_PROVIDER_SENTINEL');
    expect(calls.at(-1)?.input).not.toContain('acceptance-private.example.test');
    expect((await send()).statusCode).toBe(200);
    expect(calls.length - start).toBe(1);
    const messages = await app.inject({
      method: 'GET',
      url: `${prefix}/requirements/${rid}/analysis-conversations/${conv.id}/messages`,
      headers: headers(),
    });
    expect(analysisMessageList.parse(messages.json<unknown>()).items).toHaveLength(2);
    const privateRead = await app.inject({
      method: 'GET',
      url: `${prefix}/requirements/${rid}/analysis-conversations/${conv.id}/messages`,
      headers: headers(member),
    });
    expect(privateRead.statusCode).toBe(404);
  });
  it('invalidates a late AI response when PRD changes and releases the conversation', async () => {
    const rid = await req(),
      created = await file(rid);
    const conv = analysisConversation.parse(
      (
        await app.inject({
          method: 'POST',
          url: `${prefix}/requirements/${rid}/analysis-conversations`,
          headers: headers(),
          payload: {},
        })
      ).json<unknown>(),
    );
    let finish: ((result: ProviderResult) => void) | undefined;
    let started: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const original = modelHandler;
    modelHandler = () => {
      started?.();
      return new Promise((resolve) => {
        finish = resolve;
      });
    };
    try {
      const pending = app.inject({
        method: 'POST',
        url: `${prefix}/requirements/${rid}/analysis-conversations/${conv.id}/messages`,
        headers: headers(),
        payload: {
          conversationVersion: 1,
          question: '概括',
          context: { mode: 'all', requirementVersion: 0, prdVersion: 1 },
        },
      });
      await ready;
      const replacement = await upload(rid, 'prd', '# Changed');
      const response = await app.inject({
        method: 'POST',
        url: `${prefix}/requirements/${rid}/resources/${created.node.id}/replace`,
        headers: headers(),
        payload: { version: 1, treeVersion: 1, attachmentId: replacement.id },
      });
      expect(response.statusCode, response.body).toBe(200);
      finish?.({
        content: '{"answerMd":"Late","citations":[]}',
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        httpStatus: 200,
      });
      const result = await pending;
      expect(result.statusCode).toBe(409);
      const messages = analysisMessageList.parse(
        (
          await app.inject({
            method: 'GET',
            url: `${prefix}/requirements/${rid}/analysis-conversations/${conv.id}/messages`,
            headers: headers(),
          })
        ).json<unknown>(),
      );
      expect(messages.conversation.inFlightRequestId).toBeNull();
      expect(messages.items.find((m) => m.role === 'assistant')?.status).toBe('invalid');
    } finally {
      modelHandler = original;
    }
  });
  it('deletes demand resources, references, tickets and chat content atomically', async () => {
    const rid = await req();
    await file(rid);
    const orphan = await upload(rid, 'prd', '# Unmounted');
    const prototype = await file(rid, 'prototype', '<!doctype html><html>Prototype</html>');
    const ticket = await app.inject({
      method: 'POST',
      url: `${prefix}/requirements/${rid}/resources/${prototype.node.id}/preview-tickets`,
      headers: headers(),
      payload: { contentRevision: 1 },
    });
    expect(ticket.statusCode, ticket.body).toBe(200);
    const conv = analysisConversation.parse(
      (
        await app.inject({
          method: 'POST',
          url: `${prefix}/requirements/${rid}/analysis-conversations`,
          headers: headers(),
          payload: {},
        })
      ).json<unknown>(),
    );
    const answer = await app.inject({
      method: 'POST',
      url: `${prefix}/requirements/${rid}/analysis-conversations/${conv.id}/messages`,
      headers: headers(),
      payload: {
        conversationVersion: 1,
        question: '概括此需求',
        context: { mode: 'all', requirementVersion: 0, prdVersion: 1 },
      },
    });
    expect(answer.statusCode, answer.body).toBe(200);
    const response = await app.inject({
      method: 'DELETE',
      url: `${prefix}/requirements/${rid}?version=0`,
      headers: headers(),
    });
    expect(response.statusCode, response.body).toBe(204);
    expect((await db.attachments.findUniqueOrThrow({ where: { id: orphan.id } })).status).toBe(
      'deleted',
    );
    const read = await app.inject({
      method: 'GET',
      url: `${prefix}/attachments/${orphan.id}/content`,
      headers: headers(),
    });
    expect(read.statusCode).toBe(404);
    expect(await db.requirementResources.count({ where: { requirementId: rid } })).toBe(0);
    expect(await db.requirementPreviewTickets.count({ where: { requirementId: rid } })).toBe(0);
    expect(await db.requirementAiConversations.count({ where: { requirementId: rid } })).toBe(0);
    expect(await db.requirementAiMessages.count({ where: { conversationId: conv.id } })).toBe(0);
    expect(
      await db.attachmentReferences.count({
        where: {
          tenantId,
          documentType: 'requirement_resource',
          attachmentId: {
            in: (
              await db.attachments.findMany({
                where: { tenantId, intendedRequirementId: rid },
                select: { id: true },
              })
            ).map((f) => f.id),
          },
        },
      }),
    ).toBe(0);
  });
  it('rejects concurrent turns, cancels once, and never publishes a late model answer', async () => {
    const rid = await req();
    const conv = analysisConversation.parse(
      (
        await app.inject({
          method: 'POST',
          url: `${prefix}/requirements/${rid}/analysis-conversations`,
          headers: headers(),
          payload: {},
        })
      ).json<unknown>(),
    );
    let entered: (() => void) | undefined, finish: ((result: ProviderResult) => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const original = modelHandler;
    modelHandler = () => {
      entered?.();
      return new Promise((resolve) => {
        finish = resolve;
      });
    };
    const payload = {
      conversationVersion: 1,
      question: '概括',
      context: { mode: 'all', requirementVersion: 0, prdVersion: 0 },
    };
    const pending = app.inject({
      method: 'POST',
      url: `${prefix}/requirements/${rid}/analysis-conversations/${conv.id}/messages`,
      headers: headers(),
      payload,
    });
    try {
      await ready;
      const busy = await app.inject({
        method: 'POST',
        url: `${prefix}/requirements/${rid}/analysis-conversations/${conv.id}/messages`,
        headers: headers(),
        payload,
      });
      expect(busy.statusCode, busy.body).toBe(409);
      const active = await db.requirementAiConversations.findUniqueOrThrow({
        where: { id: conv.id },
      });
      const stop = await app.inject({
        method: 'POST',
        url: `${prefix}/requirements/${rid}/analysis-conversations/${conv.id}/requests/${active.inFlightRequestId}/cancel`,
        headers: headers(),
      });
      expect(analysisRequest.parse(stop.json<unknown>()).status).toBe('invalid');
      finish?.({
        content: '{"answerMd":"MUST_NOT_PUBLISH","citations":[]}',
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        httpStatus: 200,
      });
      expect((await pending).statusCode).toBe(409);
      const saved = await db.requirementAiMessages.findFirstOrThrow({
        where: { conversationId: conv.id, role: 'assistant' },
      });
      expect(saved.status).toBe('cancelled');
      expect(saved.contentMd).toBe('');
    } finally {
      finish?.({ content: '{"answerMd":"unused","citations":[]}', usage: null, httpStatus: 200 });
      modelHandler = original;
      await pending;
    }
  });
  it('expires preview credentials and permits archived reading without writes or new analysis', async () => {
    const rid = await req(),
      prd = await file(rid),
      prototype = await file(rid, 'prototype', '<!doctype html><html>Archived</html>');
    const ticket = previewTicket.parse(
      (
        await app.inject({
          method: 'POST',
          url: `${prefix}/requirements/${rid}/resources/${prototype.node.id}/preview-tickets`,
          headers: headers(),
          payload: { contentRevision: 1 },
        })
      ).json<unknown>(),
    );
    await db.requirementPreviewTickets.updateMany({
      where: { requirementId: rid },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await app.inject({
      method: 'POST',
      url: '/api/requirement-preview/render',
      headers: {
        host: '127.0.0.1:5174',
        origin: 'http://127.0.0.1:5173',
        'content-type': 'application/x-www-form-urlencoded',
      },
      payload: new URLSearchParams({ ticket: ticket.ticket }).toString(),
    });
    expect(expired.statusCode).toBe(403);
    const actor = await app.get(AuthService).authenticate(tokens.get(owner) ?? '');
    const project = await db.projects.findUniqueOrThrow({ where: { id: projectId } });
    await app
      .get(ProjectsService)
      .lifecycle(actor, tenantId, projectId, project.version, 'archive', newId());
    try {
      expect(
        (
          await app.inject({
            method: 'GET',
            url: `${prefix}/requirements/${rid}/resources/${prd.node.id}/markdown`,
            headers: headers(),
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `${prefix}/requirements/${rid}/resources/${prototype.node.id}/preview-tickets`,
            headers: headers(),
            payload: { contentRevision: 1 },
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `${prefix}/requirements/${rid}/resources`,
            headers: headers(),
            payload: { category: 'prd', nodeType: 'folder', name: 'blocked', treeVersion: 2 },
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `${prefix}/requirements/${rid}/analysis-conversations`,
            headers: headers(),
            payload: {},
          })
        ).statusCode,
      ).toBe(409);
    } finally {
      const current = await db.projects.findUniqueOrThrow({ where: { id: projectId } });
      await app
        .get(ProjectsService)
        .lifecycle(actor, tenantId, projectId, current.version, 'restore', newId());
    }
  });
});
