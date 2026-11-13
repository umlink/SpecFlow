import { cleanupRequirementSources } from './support/requirement-cleanup.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import type { Actor } from '../src/modules/identity/actor.js';
import { AiProvider } from '../src/infrastructure/ai/ai-provider.js';
import type { ProviderResult } from '../src/infrastructure/ai/ai-provider.js';
import { AiRuntime } from '../src/infrastructure/ai/ai-runtime.js';
import { requirementResponse } from '../src/modules/requirements/dto/requirements.dto.js';
import { breakdownOutput } from '../src/modules/ai/dto/breakdown.dto.js';
import { reportListResponse, reportRequestSchema } from '../src/modules/reports/dto/reports.dto.js';
import { tenantSchema } from '../src/modules/workspace/dto/workspace.dto.js';
import { newId } from '../src/common/utils/id.js';
import { testDatabase } from './support/database.js';

const db = testDatabase();
const tenants: string[] = [],
  users: string[] = [];
let app: NestFastifyApplication;
class PausedProvider {
  calls = 0;
  private next: { started: () => void; resume: Promise<void>; content: string } | null = null;
  pause(content: string) {
    this.calls = 0;
    let started = () => {},
      release = () => {};
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const resume = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.next = { started, resume, content };
    return { ready, release };
  }
  async complete(): Promise<ProviderResult> {
    const next = this.next;
    if (!next) throw new Error('The provider must be explicitly paused by this test.');
    this.calls++;
    next.started();
    await next.resume;
    return {
      content: next.content,
      usage: { promptTokens: 11, completionTokens: 7, totalTokens: 18 },
      httpStatus: 200,
    };
  }
}
const provider = new PausedProvider();
type Identity = { actor: Actor; token: string };
type Fixture = { tid: string; pid: string; owner: Identity; member: Identity; platform: Identity };
async function identity(tid: string | null, platformRole = 'none'): Promise<Identity> {
  const id = newId(),
    sid = newId();
  users.push(id);
  await db.users.create({
    data: {
      id,
      email: id + '@ai-revocation.test',
      username: id,
      displayName: 'Revocation fixture',
      passwordHash: 'unused-fixture-password-hash',
      platformRole,
    },
  });
  await db.refreshTokens.create({
    data: {
      id: newId(),
      userId: id,
      familyId: sid,
      tokenHash: createHash('sha256').update(newId()).digest('hex'),
      userTokenVersion: 0,
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  const actor: Actor = { userId: id, sessionId: sid, tokenVersion: 0, tenantId: tid, platformRole };
  const access = await app.get(AuthService).issueAccess(actor, tid);
  return { actor, token: access.accessToken };
}
async function fixture(): Promise<Fixture> {
  const tid = newId(),
    pid = newId();
  tenants.push(tid);
  const owner = await identity(tid),
    member = await identity(tid),
    platform = await identity(null, 'platform_admin');
  await db.tenants.create({
    data: {
      id: tid,
      name: 'AI revocation regression',
      slug: tid,
      status: 'active',
      activatedAt: new Date(),
      ownerUserId: owner.actor.userId,
    },
  });
  await db.tenantSettings.create({
    data: { tenantId: tid, notificationDefaults: {}, aiEnabled: true },
  });
  await db.tenantMembers.createMany({
    data: [
      {
        id: newId(),
        tenantId: tid,
        userId: owner.actor.userId,
        role: 'owner',
        status: 'active',
        joinedAt: new Date(),
      },
      {
        id: newId(),
        tenantId: tid,
        userId: member.actor.userId,
        role: 'member',
        status: 'active',
        joinedAt: new Date(),
      },
    ],
  });
  await db.projects.create({
    data: {
      id: pid,
      tenantId: tid,
      key: 'RACE',
      name: 'AI revocation project',
      leaderId: owner.actor.userId,
      createdBy: owner.actor.userId,
    },
  });
  for (const [person, role] of [
    [owner, 'leader'],
    [member, 'member'],
  ] as const) {
    await db.projectMembers.create({
      data: {
        id: newId(),
        tenantId: tid,
        projectId: pid,
        userId: person.actor.userId,
        role,
        status: 'active',
        joinedAt: new Date(),
      },
    });
    await db.projectMemberPeriods.create({
      data: {
        id: newId(),
        tenantId: tid,
        projectId: pid,
        userId: person.actor.userId,
        joinedAt: new Date('2026-01-01T00:00:00Z'),
      },
    });
  }
  const providerId = newId();
  await db.aiProviders.create({
    data: {
      id: providerId,
      tenantId: tid,
      name: 'Paused external provider',
      baseUrl: 'https://ai-revocation.test/v1',
      timeoutMs: 30000,
      ...app.get(AiRuntime).encrypt('fixture-only-provider-key', tid, providerId),
    },
  });
  await db.aiFeatureConfigs.createMany({
    data: ['breakdown', 'weekly_report'].map((feature) => ({
      id: newId(),
      tenantId: tid,
      feature,
      enabled: true,
      providerId,
      model: 'revocation-model',
      contextTokens: 200000,
      maxOutputTokens: 4096,
    })),
  });
  return { tid, pid, owner, member, platform };
}
function api(
  person: Identity,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  body?: object,
  key = newId(),
) {
  return app.inject({
    method,
    url: '/api' + path,
    headers: { authorization: 'Bearer ' + person.token, 'idempotency-key': key },
    ...(body ? { payload: body } : {}),
  });
}
const projectPath = (f: Fixture) => `/tenants/${f.tid}/projects/${f.pid}`;
async function waitForProvider(
  pause: { ready: Promise<void> },
  pending: Promise<{ statusCode: number }>,
) {
  await Promise.race([
    pause.ready,
    pending.then((response) => {
      throw new Error(
        'The request ended before reaching the external provider: ' + response.statusCode,
      );
    }),
  ]);
}
async function requestRow(f: Fixture, key: string) {
  return db.aiRequests.findFirstOrThrow({
    where: { tenantId: f.tid, userId: f.member.actor.userId, requestKey: key },
  });
}
async function assertSpentButNotCommitted(f: Fixture, requestId: string) {
  const request = await db.aiRequests.findUniqueOrThrow({ where: { id: requestId } });
  expect(request.status).toBe('invalid');
  const attempts = await db.aiAttempts.findMany({ where: { aiRequestId: requestId } });
  expect(attempts).toHaveLength(1);
  expect(attempts[0]).toMatchObject({ status: 'success', estimatedUsage: false, totalTokens: 18 });
  const usage = await db.aiUsageMonthly.findMany({ where: { tenantId: f.tid } });
  expect(usage.reduce((sum, item) => sum + item.totalTokens, 0n)).toBe(18n);
  expect(usage.reduce((sum, item) => sum + item.successfulCallCount, 0)).toBe(0);
  expect(await db.weeklyReports.count({ where: { tenantId: f.tid } })).toBe(0);
  expect(await db.tasks.count({ where: { tenantId: f.tid } })).toBe(0);
  expect(provider.calls).toBe(1);
}
async function nonTaskHours(f: Fixture) {
  await db.timeEntries.create({
    data: {
      id: newId(),
      tenantId: f.tid,
      projectId: f.pid,
      userId: f.member.actor.userId,
      workDate: new Date('2026-01-05T00:00:00Z'),
      hours: '1.00',
      note: 'PRIVATE_REVOCATION_ENTRY_NOTE',
      createdBy: f.member.actor.userId,
      updatedBy: f.member.actor.userId,
    },
  });
}
const reportPeriod = { periodStart: '2026-01-05', periodEnd: '2026-01-09' };
const reportNarrative = JSON.stringify({
  summary: 'Paused report narrative.',
  progress: 'No task state progress.',
  risks: 'No current rule risk.',
  nextSteps: 'Review supplied project facts.',
});
beforeAll(async () => {
  const config = new ConfigService({
    ...process.env,
    AI_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    AI_ENCRYPTION_KEY_VERSION: 1,
  });
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ConfigService)
    .useValue(config)
    .overrideProvider(AiProvider)
    .useValue(provider)
    .compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await setupApp(app);

  installEnvelopePayloadReader(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});
afterAll(async () => {
  await app?.close();
  const where = { tenantId: { in: tenants } };
  await db.$transaction(async (tx) => {
    await tx.idempotencyKeys.deleteMany({ where });
    await tx.auditLogs.deleteMany({ where: { OR: [where, { actorUserId: { in: users } }] } });
    await tx.notifications.deleteMany({ where });
    await tx.weeklyReports.deleteMany({ where });
    await tx.aiAttempts.deleteMany({ where });
    await tx.aiRequests.deleteMany({ where });
    await tx.aiUsageMonthly.deleteMany({ where });
    await tx.aiFeatureConfigs.deleteMany({ where });
    await tx.aiProviders.deleteMany({ where });
    await tx.timeEntries.deleteMany({ where });
    await tx.taskStatusHistory.deleteMany({ where });
    await tx.tasks.deleteMany({ where });
    await tx.requirementStatusHistory.deleteMany({ where });
    await cleanupRequirementSources(tx, where);
    await tx.requirements.deleteMany({ where });
    await tx.projectMemberPeriods.deleteMany({ where });
    await tx.projectMembers.deleteMany({ where });
    await tx.projects.deleteMany({ where });
    await tx.tenantMembers.deleteMany({ where });
    await tx.tenantSettings.deleteMany({ where });
    await tx.tenants.deleteMany({ where: { id: { in: tenants } } });
    await tx.refreshTokens.deleteMany({ where: { userId: { in: users } } });
    await tx.users.deleteMany({ where: { id: { in: users } } });
  });
  await db.$disconnect();
});

describe('cross-module in-flight AI revocation with real HTTP and MySQL', () => {
  it('deletes the actual source requirement while breakdown is running and refuses old create/generate/confirm replays', async () => {
    const f = await fixture(),
      createKey = newId(),
      generationKey = newId();
    const body = {
      title: 'PRIVATE_DELETED_REQUIREMENT_TITLE',
      descriptionMd: 'PRIVATE_DELETED_REQUIREMENT_BODY',
      priority: 'P2',
    };
    const created = await api(f.member, 'POST', projectPath(f) + '/requirements', body, createKey);
    expect(created.statusCode, created.body).toBe(200);
    const source = requirementResponse.parse(created.json<unknown>());
    const drafts = [
      {
        title: 'First paused draft',
        descriptionMd: 'Suggested task.',
        priority: 'P2',
        estimateHours: '1.00',
      },
      {
        title: 'Second paused draft',
        descriptionMd: 'Suggested task.',
        priority: 'P2',
        estimateHours: '1.00',
      },
    ];
    const output = breakdownOutput.parse({
      answerMd: '需要补充实现与验证任务。',
      assessment: [
        {
          requirement: 'Implement the source requirement',
          coverage: 'uncovered',
          taskIds: [],
          sourceIds: ['brief'],
          explanation: 'No existing tasks cover this requirement.',
        },
      ],
      questions: [],
      drafts: drafts.map((draft) => ({ ...draft, sourceIds: ['brief'] })),
    });
    const pause = provider.pause(JSON.stringify(output));
    const pending = api(
      f.member,
      'POST',
      projectPath(f) + `/requirements/${source.id}/breakdown-requests`,
      { sourceVersion: source.version, messages: [{ role: 'user', contentMd: '请拆解该需求' }] },
      generationKey,
    );
    await waitForProvider(pause, pending);
    let requestId: string;
    try {
      const deletion = await api(
        f.member,
        'DELETE',
        projectPath(f) + `/requirements/${source.id}?version=${source.version}`,
      );
      expect(deletion.statusCode, deletion.body).toBe(204);
      expect(await db.requirements.count({ where: { id: source.id, tenantId: f.tid } })).toBe(0);
      const request = await requestRow(f, generationKey);
      requestId = request.id;
      expect(request).toMatchObject({ status: 'invalid', errorCode: 'SOURCE_DELETED' });
    } finally {
      pause.release();
    }
    const response = await pending;
    expect([404, 409]).toContain(response.statusCode);
    expect(response.body).not.toContain('PRIVATE_DELETED_REQUIREMENT');
    expect(response.body).not.toContain('First paused draft');
    await assertSpentButNotCommitted(f, requestId);
    const createReplay = await api(
      f.member,
      'POST',
      projectPath(f) + '/requirements',
      body,
      createKey,
    );
    const generationReplay = await api(
      f.member,
      'POST',
      projectPath(f) + `/requirements/${source.id}/breakdown-requests`,
      { sourceVersion: source.version, messages: [{ role: 'user', contentMd: '请拆解该需求' }] },
      generationKey,
    );
    const confirmation = await api(
      f.member,
      'POST',
      projectPath(f) + `/requirements/${source.id}/confirm-breakdown`,
      { requestId, sourceVersion: source.version, tasks: [drafts[0]] },
    );
    for (const rejected of [createReplay, generationReplay, confirmation]) {
      expect(rejected.statusCode, rejected.body).toBe(404);
      expect(rejected.body).not.toContain('PRIVATE_DELETED_REQUIREMENT');
    }
    expect(JSON.stringify((await requestRow(f, generationKey)).requestParamsJson)).not.toContain(
      'PRIVATE_DELETED_REQUIREMENT',
    );
  }, 45000);
  it('disables and re-enables the actual tenant while a member weekly report is running without reviving the request', async () => {
    const f = await fixture();
    await nonTaskHours(f);
    const key = newId(),
      pause = provider.pause(reportNarrative);
    const pending = api(
      f.member,
      'POST',
      projectPath(f) + '/weekly-report-requests',
      reportPeriod,
      key,
    );
    await waitForProvider(pause, pending);
    let requestId: string;
    try {
      const disabled = await api(f.platform, 'POST', `/platform/tenants/${f.tid}/disable`, {
        version: 0,
      });
      expect(disabled.statusCode, disabled.body).toBe(200);
      const tenant = tenantSchema.parse(disabled.json<unknown>());
      const request = await requestRow(f, key);
      requestId = request.id;
      expect(request).toMatchObject({ status: 'invalid', errorCode: 'ACCESS_REVOKED' });
      const enabled = await api(f.platform, 'POST', `/platform/tenants/${f.tid}/enable`, {
        version: tenant.version,
      });
      expect(enabled.statusCode, enabled.body).toBe(200);
    } finally {
      pause.release();
    }
    const response = await pending;
    expect(response.statusCode, response.body).toBe(409);
    expect(response.body).not.toContain('Paused report narrative');
    await assertSpentButNotCommitted(f, requestId);
    const lookup = await api(
      f.member,
      'GET',
      projectPath(f) + '/weekly-report-requests/by-key/' + key,
    );
    expect(lookup.statusCode, lookup.body).toBe(200);
    expect(reportRequestSchema.parse(lookup.json<unknown>())).toMatchObject({
      requestId,
      status: 'invalid',
    });
    expect(
      (await api(f.member, 'POST', projectPath(f) + '/weekly-report-requests', reportPeriod, key))
        .statusCode,
    ).toBe(409);
    expect(provider.calls).toBe(1);
  }, 45000);
  it('removes the ordinary report creator through workspace APIs while a provider is paused and preserves only usage', async () => {
    const f = await fixture();
    await nonTaskHours(f);
    const key = newId(),
      pause = provider.pause(reportNarrative);
    const pending = api(
      f.member,
      'POST',
      projectPath(f) + '/weekly-report-requests',
      reportPeriod,
      key,
    );
    await waitForProvider(pause, pending);
    let requestId: string;
    try {
      const removed = await api(
        f.owner,
        'POST',
        `/tenants/${f.tid}/members/${f.member.actor.userId}/remove`,
        { confirmUnassign: true },
      );
      expect(removed.statusCode, removed.body).toBe(200);
      expect(
        await db.tenantMembers.findUniqueOrThrow({
          where: { tenantId_userId: { tenantId: f.tid, userId: f.member.actor.userId } },
        }),
      ).toMatchObject({ role: 'member', status: 'removed' });
      expect(
        await db.projectMembers.findFirstOrThrow({
          where: { tenantId: f.tid, projectId: f.pid, userId: f.member.actor.userId },
        }),
      ).toMatchObject({ status: 'removed' });
      const request = await requestRow(f, key);
      requestId = request.id;
      expect(request.status).toBe('invalid');
    } finally {
      pause.release();
    }
    const response = await pending;
    expect(response.statusCode, response.body).toBe(403);
    expect(response.body).not.toContain('Paused report narrative');
    await assertSpentButNotCommitted(f, requestId);
    expect(
      (await api(f.member, 'GET', projectPath(f) + '/weekly-report-requests/by-key/' + key))
        .statusCode,
    ).toBe(403);
    const history = await api(f.owner, 'GET', projectPath(f) + '/weekly-reports');
    expect(history.statusCode, history.body).toBe(200);
    expect(reportListResponse.parse(history.json<unknown>()).total).toBe(0);
    expect(
      await db.notifications.count({ where: { tenantId: f.tid, type: 'weekly_report' } }),
    ).toBe(0);
    expect(
      z
        .object({ status: z.string() })
        .parse(await db.users.findUniqueOrThrow({ where: { id: f.member.actor.userId } })).status,
    ).toBe('active');
  }, 45000);
});
