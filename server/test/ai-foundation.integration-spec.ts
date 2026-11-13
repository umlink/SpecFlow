import { cleanupRequirementSources } from './support/requirement-cleanup.js';
import { fixtureCode } from './support/business-code.js';
import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { HttpException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { AiModule } from '../src/modules/ai/ai.module.js';
import { AiRiskAdviceModule } from '../src/modules/ai/ai-risk-advice.module.js';
import { riskAdviceResponse } from '../src/modules/ai/dto/risk-advice.dto.js';
import { AiWeeklyReportsModule } from '../src/modules/ai/ai-weekly-reports.module.js';
import {
  reportGenerateResponse,
  reportRequestSchema,
  reportResponseSchema,
  reportListResponse,
} from '../src/modules/reports/dto/reports.dto.js';
import {
  breakdownResponse,
  confirmBreakdownResponse,
} from '../src/modules/ai/dto/breakdown.dto.js';
import { AiService } from '../src/modules/ai/ai.service.js';
import { AiRuntime } from '../src/infrastructure/ai/ai-runtime.js';
import { AiProvider, AiProviderError } from '../src/infrastructure/ai/ai-provider.js';
import type { ProviderCall, ProviderResult } from '../src/infrastructure/ai/ai-provider.js';
import type { Actor } from '../src/modules/identity/actor.js';
import { builtInTemplates } from '../src/modules/ai/templates.js';
import {
  featureResponseSchema,
  availabilityResponseSchema,
  providerResponseSchema,
  providerListSchema,
  settingsResponseSchema,
  templateResponseSchema,
  usageResponseSchema,
  connectionTestResponseSchema,
} from '../src/modules/ai/dto/ai.dto.js';
import { newId } from '../src/common/utils/id.js';
import { todayIn } from '../src/common/utils/calendar.js';
import { testDatabase } from './support/database.js';

const db = testDatabase();
const users: string[] = [],
  tenants: string[] = [],
  projects: string[] = [];
let app: NestFastifyApplication;
const secret = randomBytes(32).toString('base64');
class FakeProvider {
  calls: ProviderCall[] = [];
  handler: (call: ProviderCall) => Promise<ProviderResult> = () =>
    Promise.resolve({
      content: '{"ok":true}',
      usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10 },
      httpStatus: 200,
    });
  complete(call: ProviderCall) {
    this.calls.push(call);
    return this.handler(call);
  }
  reset() {
    this.calls = [];
    this.handler = () =>
      Promise.resolve({
        content: '{"ok":true}',
        usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10 },
        httpStatus: 200,
      });
  }
}
const fake = new FakeProvider();
type Fixture = {
  tid: string;
  pid: string;
  owner: string;
  member: string;
  outsider: string;
  actor: Actor;
  token: string;
  memberToken: string;
  outsiderToken: string;
};
async function identity(tid: string) {
  const id = newId(),
    sid = newId();
  users.push(id);
  await db.users.create({
    data: {
      id,
      email: id + '@ai.test',
      username: id,
      displayName: 'AI fixture',
      passwordHash: 'unused-fixture-password-hash',
    },
  });
  await db.refreshTokens.create({
    data: {
      id: newId(),
      userId: id,
      familyId: sid,
      tokenHash: createHash('sha256').update(newId()).digest('hex'),
      userTokenVersion: 0,
      expiresAt: new Date(Date.now() + 86400000),
    },
  });
  const actor: Actor = {
    userId: id,
    sessionId: sid,
    tokenVersion: 0,
    tenantId: tid,
    platformRole: 'user',
  };
  const token = await new JwtService().signAsync(
    { sub: id, sid, tokenVersion: 0, tenantId: tid },
    {
      secret: process.env.JWT_ACCESS_SECRET,
      algorithm: 'HS256',
      issuer: 'aiflow',
      audience: 'aiflow-web',
      expiresIn: 900,
    },
  );
  return { id, actor, token };
}
async function fixture(): Promise<Fixture> {
  fake.reset();
  const tid = newId(),
    pid = newId();
  tenants.push(tid);
  projects.push(pid);
  const owner = await identity(tid),
    member = await identity(tid),
    outsider = await identity(tid);
  await db.tenants.create({
    data: {
      id: tid,
      name: 'AI test',
      slug: tid,
      status: 'active',
      activatedAt: new Date(),
      ownerUserId: owner.id,
    },
  });
  await db.tenantSettings.create({ data: { tenantId: tid, notificationDefaults: {} } });
  await db.tenantMembers.createMany({
    data: [
      {
        id: newId(),
        tenantId: tid,
        userId: owner.id,
        role: 'owner',
        status: 'active',
        joinedAt: new Date(),
      },
      {
        id: newId(),
        tenantId: tid,
        userId: member.id,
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
      name: 'AI project',
      key: 'AI',
      leaderId: owner.id,
      createdBy: owner.id,
    },
  });
  await db.projectMembers.createMany({
    data: [
      {
        id: newId(),
        tenantId: tid,
        projectId: pid,
        userId: owner.id,
        role: 'leader',
        status: 'active',
        joinedAt: new Date(),
      },
      {
        id: newId(),
        tenantId: tid,
        projectId: pid,
        userId: member.id,
        role: 'member',
        status: 'active',
        joinedAt: new Date(),
      },
    ],
  });
  return {
    tid,
    pid,
    owner: owner.id,
    member: member.id,
    outsider: outsider.id,
    actor: owner.actor,
    token: owner.token,
    memberToken: member.token,
    outsiderToken: outsider.token,
  };
}
function request(
  f: Fixture,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  payload?: object,
  key = newId(),
  token = f.token,
) {
  return app.inject({
    method,
    url: `/api/tenants/${f.tid}/ai/${path}`,
    headers: { authorization: 'Bearer ' + token, 'idempotency-key': key },
    ...(payload ? { payload } : {}),
  });
}
async function provider(f: Fixture, key = newId()) {
  const response = await request(
    f,
    'POST',
    'providers',
    {
      name: 'Model',
      baseUrl: 'https://model.test/v1',
      apiKey: 'fixture-provider-key',
      timeoutSeconds: 30,
    },
    key,
  );
  expect(response.statusCode, response.body).toBe(200);
  return providerResponseSchema.parse(response.json<unknown>());
}
async function enabled(f: Fixture, usesTime = false) {
  const p = await provider(f);
  const response = await request(f, 'PATCH', 'features/breakdown', {
    version: 0,
    enabled: true,
    providerId: p.id,
    model: 'fixture-model',
    contextTokens: 200000,
    maxOutputTokens: 4096,
  });
  expect(response.statusCode, response.body).toBe(200);
  const s = await request(f, 'PATCH', 'settings', {
    version: 0,
    aiEnabled: true,
    allowTimeAggregationExternal: usesTime,
  });
  expect(s.statusCode, s.body).toBe(200);
  return p;
}
function generate(
  f: Fixture,
  key = newId(),
  extra: {
    usesTimeAggregation?: boolean;
    validateSource?: (tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]) => Promise<void>;
  } = {},
) {
  return app.get(AiService).generate(f.actor, f.tid, {
    feature: 'breakdown',
    projectId: f.pid,
    key,
    params: { sourceVersion: 0 },
    variables: {
      requirement: 'Only this requirement',
      project: 'Only this project',
      linked_tasks: 'None',
    },
    outputInstructions: 'Return {"ok":true}.',
    outputSchema: z.object({ ok: z.literal(true) }),
    ...extra,
  });
}
function gate(content = '{"ok":true}') {
  let start = () => {},
    release = () => {};
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  fake.handler = async () => {
    start();
    await pending;
    return {
      content,
      usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10 },
      httpStatus: 200,
    };
  };
  return { started, release };
}
beforeAll(async () => {
  const config = new ConfigService({
    ...process.env,
    AI_ENCRYPTION_KEY: secret,
    AI_ENCRYPTION_KEY_VERSION: 1,
  });
  const module = await Test.createTestingModule({
    imports: [AppModule, AiModule, AiWeeklyReportsModule, AiRiskAdviceModule],
  })
    .overrideProvider(ConfigService)
    .useValue(config)
    .overrideProvider(AiProvider)
    .useValue(fake)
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
  await db.$transaction(async (tx) => {
    await tx.idempotencyKeys.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.auditLogs.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.weeklyReports.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.aiAttempts.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.aiRequests.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.aiUsageMonthly.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.aiFeatureConfigs.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.aiProviders.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.notifications.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.attachmentReferences.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.taskStatusHistory.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.iterationScopeEvents.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.timeEntries.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.tasks.deleteMany({ where: { tenantId: { in: tenants } } });
    await cleanupRequirementSources(tx, { tenantId: { in: tenants } });
    await tx.requirements.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.iterations.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.projectMembers.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.projects.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.tenantSettings.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.tenantMembers.deleteMany({ where: { tenantId: { in: tenants } } });
    await tx.tenants.deleteMany({ where: { id: { in: tenants } } });
    await tx.refreshTokens.deleteMany({ where: { userId: { in: users } } });
    await tx.users.deleteMany({ where: { id: { in: users } } });
  });
  await db.$disconnect();
});

describe('AI foundation with real HTTP/MySQL and external-provider stub', () => {
  it('enforces current tenant/admin authority and exposes only availability to members', async () => {
    const f = await fixture();
    expect(
      (await request(f, 'GET', 'settings', undefined, newId(), f.memberToken)).statusCode,
    ).toBe(403);
    expect(
      (await request(f, 'GET', 'providers', undefined, newId(), f.outsiderToken)).statusCode,
    ).toBe(403);
    const availability = await request(f, 'GET', 'availability', undefined, newId(), f.memberToken);
    expect(availability.statusCode).toBe(200);
    expect(availability.body).not.toContain('baseUrl');
    await db.tenantMembers.updateMany({
      where: { tenantId: f.tid, userId: f.owner },
      data: { role: 'member' },
    });
    expect((await request(f, 'GET', 'settings')).statusCode).toBe(403);
  });
  it('encrypts provider keys with tenant/provider AAD, keeps blank updates and idempotent create', async () => {
    const f = await fixture(),
      key = newId();
    const p = await provider(f, key);
    expect((await provider(f, key)).id).toBe(p.id);
    const stored = await db.aiProviders.findUniqueOrThrow({ where: { id: p.id } });
    expect(stored.apiKeyCiphertext).not.toContain('fixture-provider-key');
    expect(app.get(AiRuntime).decrypt(stored, f.tid, p.id)).toBe('fixture-provider-key');
    expect(() => app.get(AiRuntime).decrypt(stored, f.tid, newId())).toThrow();
    const response = await request(f, 'PATCH', `providers/${p.id}`, {
      version: 0,
      apiKey: '',
      name: 'Renamed',
    });
    expect(response.statusCode, response.body).toBe(200);
    expect((await db.aiProviders.findUniqueOrThrow({ where: { id: p.id } })).apiKeyCiphertext).toBe(
      stored.apiKeyCiphertext,
    );
    expect(response.body).not.toContain('ciphertext');
    expect(response.body).not.toContain('fixture-provider-key');
    const list = providerListSchema.parse((await request(f, 'GET', 'providers')).json<unknown>());
    expect(list.total).toBe(1);
  });
  it('deletes an unbound provider once and prevents create replay from revealing deleted metadata', async () => {
    const f = await fixture(),
      createKey = newId(),
      deleteKey = newId();
    const p = await provider(f, createKey);
    const path = `providers/${p.id}?version=${p.version}`;
    expect((await request(f, 'DELETE', path, undefined, deleteKey)).statusCode).toBe(204);
    expect((await request(f, 'DELETE', path, undefined, deleteKey)).statusCode).toBe(204);
    expect(
      await db.auditLogs.count({ where: { tenantId: f.tid, action: 'ai.provider.delete' } }),
    ).toBe(1);
    const replay = await request(
      f,
      'POST',
      'providers',
      {
        name: 'Model',
        baseUrl: 'https://model.test/v1',
        apiKey: 'fixture-provider-key',
        timeoutSeconds: 30,
      },
      createKey,
    );
    expect(replay.statusCode, replay.body).toBe(404);
  });
  it('rejects invalid URLs, missing ability context, malformed input and stale versions', async () => {
    const f = await fixture();
    expect(
      (
        await request(f, 'POST', 'providers', {
          name: 'bad',
          baseUrl: 'ftp://model.test/v1',
          apiKey: '',
        })
      ).statusCode,
    ).toBe(400);
    const p = await provider(f);
    const unknown = await request(f, 'PATCH', 'features/breakdown', {
      version: 0,
      providerId: p.id,
      model: 'unknown',
      enabled: true,
    });
    expect(unknown.statusCode).toBe(409);
    expect(
      (await request(f, 'PATCH', `providers/${p.id}`, { version: 8, enabled: false })).statusCode,
    ).toBe(409);
    expect((await request(f, 'PATCH', 'features/anything', { version: 0 })).statusCode).toBe(400);
    expect(
      (await request(f, 'PATCH', 'settings', { version: 0, aiEnabled: true })).statusCode,
    ).toBe(409);
  });
  it('keeps built-in defaults immutable, validates placeholders and restores only one feature after save', async () => {
    const f = await fixture();
    const initial = templateResponseSchema.parse(
      (await request(f, 'GET', 'features/breakdown/template')).json<unknown>(),
    );
    expect(initial.effectiveTemplate).toBe(builtInTemplates.breakdown);
    expect(
      (
        await request(f, 'PATCH', 'features/breakdown', {
          version: 0,
          promptTemplate: '{{password}}',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await request(f, 'PATCH', 'features/breakdown', {
          version: 0,
          promptTemplate: '{{requirement}',
        })
      ).statusCode,
    ).toBe(400);
    const saved = featureResponseSchema.parse(
      (
        await request(f, 'PATCH', 'features/breakdown', {
          version: 0,
          promptTemplate: 'Custom {{requirement}}',
        })
      ).json<unknown>(),
    );
    expect(saved.isCustom).toBe(true);
    await request(f, 'PATCH', 'features/weekly_report', {
      version: 0,
      promptTemplate: 'Weekly {{project}}',
    });
    const preview = await request(f, 'POST', 'features/breakdown/preview', {
      promptTemplate: initial.builtInTemplate,
    });
    expect(preview.statusCode, preview.body).toBe(200);
    expect(fake.calls).toHaveLength(0);
    expect(
      templateResponseSchema.parse(
        (await request(f, 'GET', 'features/breakdown/template')).json<unknown>(),
      ).isCustom,
    ).toBe(true);
    const restored = await request(f, 'PATCH', 'features/breakdown', {
      version: saved.version,
      promptTemplate: null,
    });
    expect(restored.statusCode, restored.body).toBe(200);
    expect(
      templateResponseSchema.parse(
        (await request(f, 'GET', 'features/breakdown/template')).json<unknown>(),
      ),
    ).toMatchObject({ isCustom: false, effectiveTemplate: initial.builtInTemplate });
    expect(
      templateResponseSchema.parse(
        (await request(f, 'GET', 'features/weekly_report/template')).json<unknown>(),
      ).effectiveTemplate,
    ).toBe('Weekly {{project}}');
  });
  it('serializes same-version settings updates and prevents deletion of a bound provider', async () => {
    const f = await fixture();
    await enabled(f);
    const results = await Promise.all([
      request(f, 'PATCH', 'settings', { version: 1, aiMonthlyQuota: 12345 }),
      request(f, 'PATCH', 'settings', { version: 1, aiMonthlyQuota: 23456 }),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const p = providerListSchema.parse((await request(f, 'GET', 'providers')).json<unknown>())
      .items[0];
    if (!p) throw new Error('Missing fixture provider');
    expect((await request(f, 'DELETE', `providers/${p.id}?version=${p.version}`)).statusCode).toBe(
      409,
    );
    expect(
      (await request(f, 'PATCH', `providers/${p.id}`, { version: p.version, enabled: false }))
        .statusCode,
    ).toBe(409);
    expect(
      (
        await request(f, 'PATCH', `providers/${p.id}`, {
          version: p.version,
          enabled: false,
          confirmAffected: true,
        })
      ).statusCode,
    ).toBe(200);
  });
  it('tests candidate configuration without saving secrets, counts usage and replays without a second attempt', async () => {
    const f = await fixture(),
      key = newId();
    const body = {
      candidateBaseUrl: 'https://model.test/v1',
      candidateApiKey: 'candidate-secret-only-in-memory',
      model: 'fixture-model',
      timeoutSeconds: 30,
    };
    const first = await request(f, 'POST', 'connection-tests', body, key);
    expect(first.statusCode, first.body).toBe(200);
    const result = connectionTestResponseSchema.parse(first.json<unknown>());
    expect(result.status).toBe('success');
    expect((await request(f, 'POST', 'connection-tests', body, key)).statusCode).toBe(200);
    expect(fake.calls).toHaveLength(1);
    const stored = await db.aiRequests.findUniqueOrThrow({ where: { id: result.requestId } });
    expect(JSON.stringify(stored.requestParamsJson)).not.toContain('candidate-secret');
    expect(await db.aiProviders.count({ where: { tenantId: f.tid } })).toBe(0);
    const usage = usageResponseSchema.parse(
      (
        await request(
          f,
          'GET',
          `usage?month=${todayIn('Asia/Shanghai').slice(0, 7)}&feature=connection_test`,
        )
      ).json<unknown>(),
    );
    expect(usage.organizationTotalTokens).toBe('10');
    expect(usage.items[0]).toMatchObject({
      callCount: 1,
      attemptCount: 1,
      successfulCallCount: 1,
      estimatedTokens: '0',
    });
    expect(
      (await request(f, 'POST', 'connection-tests', { ...body, candidateApiKey: 'changed' }, key))
        .statusCode,
    ).toBe(409);
  });
  it('returns 202 for the same in-flight key and rejects an independent concurrent operation', async () => {
    const f = await fixture(),
      key = newId(),
      held = gate();
    const body = {
      candidateBaseUrl: 'https://model.test/v1',
      model: 'fixture-model',
      timeoutSeconds: 30,
    };
    const pending = request(f, 'POST', 'connection-tests', body, key);
    await held.started;
    try {
      expect((await request(f, 'POST', 'connection-tests', body, key)).statusCode).toBe(202);
      // Runtime permits two concurrent calls per tenant. Hold both before asserting the cap.
      const second = request(f, 'POST', 'connection-tests', body);
      while (fake.calls.length < 2) await new Promise<void>((resolve) => setTimeout(resolve, 5));
      try {
        expect((await request(f, 'POST', 'connection-tests', body)).statusCode).toBe(429);
        expect(fake.calls).toHaveLength(2);
      } finally {
        held.release();
        expect((await second).statusCode).toBe(200);
      }
    } finally {
      held.release();
    }
    expect((await pending).statusCode).toBe(200);
  });
  it('maps provider authentication failure to 502 with aiRequestId and never retries it', async () => {
    const f = await fixture();
    fake.handler = () => Promise.reject(new AiProviderError('AI_PROVIDER_AUTH_FAILED', false, 401));
    const key = newId();
    const body = {
      candidateBaseUrl: 'https://model.test/v1',
      model: 'fixture-model',
      timeoutSeconds: 30,
    };
    const response = await request(f, 'POST', 'connection-tests', body, key);
    expect(response.statusCode, response.body).toBe(502);
    const error = z
      .object({ code: z.number(), aiRequestId: z.string().uuid(), requestId: z.string() })
      .parse(response.json<unknown>());
    expect(error.code).toBe(errorCodeNumbers.AI_PROVIDER_AUTH_FAILED);
    expect(error.aiRequestId).not.toBe(error.requestId);
    expect(fake.calls).toHaveLength(1);
    const attempt = await db.aiAttempts.findFirstOrThrow({
      where: { aiRequestId: error.aiRequestId },
    });
    expect(attempt).toMatchObject({ httpStatus: 401, estimatedUsage: true, status: 'failed' });
    expect(attempt.totalTokens).toBeGreaterThan(0);
    const replay = await request(f, 'POST', 'connection-tests', body, key);
    expect(replay.statusCode, replay.body).toBe(502);
    expect(z.object({ aiRequestId: z.uuid() }).parse(replay.json<unknown>()).aiRequestId).toBe(
      error.aiRequestId,
    );
    expect(fake.calls).toHaveLength(1);
  });
  it('records both retry attempts exactly once and conservatively charges missing usage', async () => {
    const f = await fixture();
    let calls = 0;
    fake.handler = () => {
      calls++;
      return calls === 1
        ? Promise.reject(new AiProviderError('UPSTREAM_ERROR', true, 503))
        : Promise.resolve({ content: '{"ok":true}', usage: null, httpStatus: 200 });
    };
    const response = await request(f, 'POST', 'connection-tests', {
      candidateBaseUrl: 'https://model.test/v1',
      model: 'fixture-model',
      timeoutSeconds: 30,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(fake.calls).toHaveLength(2);
    const result = connectionTestResponseSchema.parse(response.json<unknown>());
    const attempts = await db.aiAttempts.findMany({
      where: { aiRequestId: result.requestId },
      orderBy: { attemptNo: 'asc' },
    });
    expect(attempts.map((a) => a.status)).toEqual(['failed', 'success']);
    expect(attempts.every((a) => a.estimatedUsage && (a.totalTokens ?? 0) > 0)).toBe(true);
    const monthly = await db.aiUsageMonthly.findFirstOrThrow({ where: { tenantId: f.tid } });
    expect(monthly).toMatchObject({
      callCount: 1,
      attemptCount: 2,
      successfulCallCount: 1,
      successCount: 1,
    });
    expect(monthly.totalTokens).toBe(
      BigInt(attempts.reduce((sum, a) => sum + (a.totalTokens ?? 0), 0)),
    );
  });
  it('rejects zero quota and oversized/unknown inputs before any request or provider attempt', async () => {
    const f = await fixture();
    await enabled(f);
    const ai = app.get(AiService);
    await expect(
      ai.generate(f.actor, f.tid, {
        feature: 'breakdown',
        projectId: f.pid,
        key: newId(),
        params: {},
        variables: { requirement: 'x'.repeat(210000), project: 'p', linked_tasks: '' },
        outputInstructions: '{}',
        outputSchema: z.object({}),
      }),
    ).rejects.toThrow();
    expect(await db.aiRequests.count({ where: { tenantId: f.tid } })).toBe(0);
    expect(
      (await request(f, 'PATCH', 'settings', { version: 1, aiMonthlyQuota: 0 })).statusCode,
    ).toBe(200);
    await expect(generate(f)).rejects.toThrow();
    expect(fake.calls).toHaveLength(0);
    expect(await db.aiRequests.count({ where: { tenantId: f.tid } })).toBe(0);
  });
  it('uses the ability context and output budgets before accounting, then invalidates a running call on budget change', async () => {
    const f = await fixture();
    await enabled(f);
    expect(
      (
        await request(f, 'PATCH', 'features/breakdown', {
          version: 1,
          contextTokens: 1000,
          maxOutputTokens: 32,
        })
      ).statusCode,
    ).toBe(200);
    await expect(generate(f)).rejects.toThrow();
    expect(fake.calls).toHaveLength(0);
    expect(await db.aiRequests.count({ where: { tenantId: f.tid } })).toBe(0);
    expect(await db.aiUsageMonthly.count({ where: { tenantId: f.tid } })).toBe(0);
    expect(
      (
        await request(f, 'PATCH', 'features/breakdown', {
          version: 2,
          contextTokens: 200000,
          maxOutputTokens: 512,
        })
      ).statusCode,
    ).toBe(200);
    const held = gate();
    const pending = generate(f);
    const settled = Promise.allSettled([pending]);
    await held.started;
    try {
      expect(fake.calls[0]?.maxOutputTokens).toBe(512);
      expect(
        (
          await request(f, 'PATCH', 'features/breakdown', {
            version: 3,
            contextTokens: 128000,
          })
        ).statusCode,
      ).toBe(200);
    } finally {
      held.release();
      await settled;
    }
    await expect(pending).rejects.toThrow();
    expect((await db.aiRequests.findFirstOrThrow({ where: { tenantId: f.tid } })).status).toBe(
      'invalid',
    );
  });
  it('keeps frozen prompt/model during edits and rejects late results after explicit disable/restore', async () => {
    const f = await fixture();
    await enabled(f);
    const held = gate();
    const pending = generate(f);
    const settled = Promise.allSettled([pending]);
    await held.started;
    try {
      expect(
        (
          await request(f, 'PATCH', 'features/breakdown', {
            version: 1,
            promptTemplate: 'New {{requirement}}',
          })
        ).statusCode,
      ).toBe(200);
      expect(fake.calls[0]?.input).toContain('请通过对话帮助团队理解当前需求');
      expect(fake.calls[0]?.input).not.toContain('New Only this requirement');
      expect(
        (
          await request(f, 'PATCH', 'settings', {
            version: 1,
            aiEnabled: false,
            confirmAffected: true,
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (await request(f, 'PATCH', 'settings', { version: 2, aiEnabled: true })).statusCode,
      ).toBe(200);
    } finally {
      held.release();
      await settled;
    }
    await expect(pending).rejects.toThrow();
    const row = await db.aiRequests.findFirstOrThrow({ where: { tenantId: f.tid } });
    expect(row.status).toBe('invalid');
    expect(
      (await db.aiUsageMonthly.findFirstOrThrow({ where: { tenantId: f.tid } })).totalTokens,
    ).toBe(10n);
  });
  it('invalidates only time-dependent requests when external-time permission is revoked', async () => {
    const f = await fixture();
    await enabled(f, true);
    const held = gate();
    const pending = generate(f, newId(), { usesTimeAggregation: true });
    await held.started;
    try {
      expect(
        (
          await request(f, 'PATCH', 'settings', {
            version: 1,
            allowTimeAggregationExternal: false,
            confirmAffected: true,
          })
        ).statusCode,
      ).toBe(200);
    } finally {
      held.release();
    }
    await expect(pending).rejects.toThrow();
    expect((await db.aiRequests.findFirstOrThrow({ where: { tenantId: f.tid } })).status).toBe(
      'invalid',
    );
  });
  it('rechecks project qualification and source validation before accepting a generated result', async () => {
    const f = await fixture();
    await enabled(f);
    const held = gate();
    const pending = generate(f);
    await held.started;
    await db.projectMembers.updateMany({
      where: { tenantId: f.tid, userId: f.owner },
      data: { status: 'removed' },
    });
    held.release();
    await expect(pending).rejects.toThrow();
    expect((await db.aiRequests.findFirstOrThrow({ where: { tenantId: f.tid } })).status).toBe(
      'invalid',
    );
    expect((await db.aiAttempts.findFirstOrThrow({ where: { tenantId: f.tid } })).totalTokens).toBe(
      10,
    );
  });
  it('recovers an interrupted attempt once and never lets late usage revive the expired request', async () => {
    const f = await fixture();
    await enabled(f);
    const held = gate();
    const pending = generate(f);
    await held.started;
    const row = await db.aiRequests.findFirstOrThrow({ where: { tenantId: f.tid } });
    await db.aiRequests.update({
      where: { id: row.id },
      data: { deadlineAt: new Date(Date.now() - 1000) },
    });
    await app.get(AiService).recover(100, f.tid);
    const once = await db.aiUsageMonthly.findFirstOrThrow({ where: { tenantId: f.tid } });
    expect(once.estimatedTokens).toBeGreaterThan(0n);
    await app.get(AiService).recover(100, f.tid);
    held.release();
    await expect(pending).rejects.toThrow();
    const twice = await db.aiUsageMonthly.findFirstOrThrow({ where: { tenantId: f.tid } });
    expect(twice.totalTokens).toBe(once.totalTokens);
    expect(twice.successfulCallCount).toBe(0);
    expect((await db.aiRequests.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(
      'failed',
    );
  });
  it('commits business output and request success atomically, and scopes request lookups to the caller', async () => {
    const f = await fixture();
    await enabled(f);
    let committed = false;
    const result = await app.get(AiService).generate(f.actor, f.tid, {
      feature: 'breakdown',
      projectId: f.pid,
      key: newId(),
      params: {},
      variables: { requirement: 'One', project: 'P', linked_tasks: 'None' },
      outputInstructions: '{"ok":true}',
      outputSchema: z.object({ ok: z.literal(true) }),
      commit: async (tx, output, context) => {
        expect(output.ok).toBe(true);
        await tx.auditLogs.create({
          data: {
            id: newId(),
            tenantId: f.tid,
            actorUserId: f.owner,
            action: 'ai.test.commit',
            objectType: 'ai_request',
            objectId: context.requestId,
            result: 'success',
            metadata: {},
          },
        });
        committed = true;
      },
    });
    expect(result.replayed).toBe(false);
    expect(committed).toBe(true);
    expect(await db.auditLogs.count({ where: { tenantId: f.tid, action: 'ai.test.commit' } })).toBe(
      1,
    );
    await expect(
      app.get(AiService).request({ ...f.actor, userId: f.member }, f.tid, f.pid, {
        id: result.requestId,
        feature: 'breakdown',
      }),
    ).rejects.toBeInstanceOf(HttpException);
    const settings = settingsResponseSchema.parse(
      (await request(f, 'GET', 'settings')).json<unknown>(),
    );
    expect(settings.aiEnabled).toBe(true);
  });
});

const drafts = (count = 2) =>
  Array.from({ length: count }, (_, index) => ({
    title: `Draft ${index + 1}`,
    descriptionMd: 'A bounded task suggestion.',
    priority: 'P2',
    estimateHours: '1.00',
    sourceIds: ['brief'],
  }));
const breakdownQuestion = [{ role: 'user', contentMd: '请拆解当前需求' }];
const breakdownAnswer = (count = 2) => ({
  answerMd: '当前需求的实现任务尚不完整，建议补充以下任务。',
  assessment: [
    {
      requirement: 'Current source',
      coverage: 'uncovered',
      taskIds: [],
      sourceIds: ['brief'],
      explanation: 'Implementation tasks are missing.',
    },
  ],
  questions: [],
  drafts: drafts(count),
});
async function requirement(f: Fixture, iterationId: string | null = null) {
  return db.requirements.create({
    data: {
      code: fixtureCode('R'),
      id: newId(),
      tenantId: f.tid,
      projectId: f.pid,
      title: 'Source requirement',
      descriptionMd: 'Allowed text ![private](/api/tenants/private/attachments/secret/content)',
      priority: 'P2',
      createdBy: f.owner,
      iterationId,
    },
  });
}
function breakdownRequest(
  f: Fixture,
  id: string,
  action: 'breakdown-requests' | 'confirm-breakdown',
  payload: object,
  key = newId(),
) {
  return app.inject({
    method: 'POST',
    url: `/api/tenants/${f.tid}/projects/${f.pid}/requirements/${id}/${action}`,
    headers: { authorization: 'Bearer ' + f.token, 'idempotency-key': key },
    payload,
  });
}
async function generated(f: Fixture, id: string, count = 2, key = newId()) {
  fake.handler = () =>
    Promise.resolve({
      content: JSON.stringify(breakdownAnswer(count)),
      usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10 },
      httpStatus: 200,
    });
  const response = await breakdownRequest(
    f,
    id,
    'breakdown-requests',
    { sourceVersion: 0, messages: breakdownQuestion },
    key,
  );
  expect(response.statusCode, response.body).toBe(200);
  const result = breakdownResponse.parse(response.json<unknown>());
  if (result.status !== 'success') throw new Error('Expected generated drafts');
  return {
    ...result,
    drafts: result.drafts.map(({ title, descriptionMd, priority, estimateHours }) => ({
      title,
      descriptionMd,
      priority,
      estimateHours,
    })),
  };
}
describe('AI requirement breakdown with real HTTP/MySQL and shared task creation', () => {
  it('generates incremental transient drafts, strips image URLs, creates no tasks and never re-calls the same key', async () => {
    const f = await fixture();
    await enabled(f);
    const source = await requirement(f),
      key = newId();
    const result = await generated(f, source.id, 2, key);
    expect(result.drafts).toHaveLength(2);
    expect(await db.tasks.count({ where: { tenantId: f.tid } })).toBe(0);
    expect(fake.calls[0]?.input).toContain('[图片已省略]');
    expect(fake.calls[0]?.input).not.toContain('/attachments/secret/content');
    const repeated = await breakdownRequest(
      f,
      source.id,
      'breakdown-requests',
      { sourceVersion: 0, messages: breakdownQuestion },
      key,
    );
    expect(repeated.statusCode).toBe(409);
    expect(fake.calls).toHaveLength(1);
    const row = await db.aiRequests.findUniqueOrThrow({ where: { id: result.requestId } });
    expect(JSON.stringify(row.requestParamsJson)).not.toContain('Source requirement');
  });
  it('confirms one selected draft atomically and replays the same key without duplicate task/history rows', async () => {
    const f = await fixture();
    await enabled(f);
    const source = await requirement(f),
      result = await generated(f, source.id),
      key = newId();
    const payload = { requestId: result.requestId, sourceVersion: 0, tasks: [result.drafts[0]] };
    const first = await breakdownRequest(f, source.id, 'confirm-breakdown', payload, key);
    expect(first.statusCode, first.body).toBe(200);
    const created = confirmBreakdownResponse.parse(first.json<unknown>()).createdTasks;
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      requirementId: source.id,
      iterationId: null,
      status: 'todo',
      assignee: null,
    });
    expect(
      (await breakdownRequest(f, source.id, 'confirm-breakdown', payload, key)).statusCode,
    ).toBe(200);
    expect((await breakdownRequest(f, source.id, 'confirm-breakdown', payload)).statusCode).toBe(
      409,
    );
    expect(await db.tasks.count({ where: { tenantId: f.tid } })).toBe(1);
    expect(await db.taskStatusHistory.count({ where: { tenantId: f.tid } })).toBe(1);
    expect(
      (await db.aiRequests.findUniqueOrThrow({ where: { id: result.requestId } })).confirmedAt,
    ).not.toBeNull();
  });
  it('rejects zero selected drafts and rolls back every task if any assignee is outside the project', async () => {
    const f = await fixture();
    await enabled(f);
    const source = await requirement(f),
      result = await generated(f, source.id);
    expect(
      (
        await breakdownRequest(f, source.id, 'confirm-breakdown', {
          requestId: result.requestId,
          sourceVersion: 0,
          tasks: [],
        })
      ).statusCode,
    ).toBe(400);
    const response = await breakdownRequest(f, source.id, 'confirm-breakdown', {
      requestId: result.requestId,
      sourceVersion: 0,
      tasks: [result.drafts[0], { ...result.drafts[1], assigneeId: f.outsider }],
    });
    expect(response.statusCode, response.body).toBe(400);
    expect(await db.tasks.count({ where: { tenantId: f.tid } })).toBe(0);
    expect(
      (await db.aiRequests.findUniqueOrThrow({ where: { id: result.requestId } })).confirmedAt,
    ).toBeNull();
  });
  it('inherits the source iteration and rejects client-supplied different iteration or requirement', async () => {
    const f = await fixture();
    await enabled(f);
    const iterationId = newId();
    await db.iterations.create({
      data: {
        code: fixtureCode('I'),
        id: iterationId,
        tenantId: f.tid,
        projectId: f.pid,
        name: 'Plan',
        plannedStartDate: new Date('2026-01-01'),
        plannedEndDate: new Date('2026-01-08'),
        createdBy: f.owner,
      },
    });
    const source = await requirement(f, iterationId),
      result = await generated(f, source.id);
    expect(
      (
        await breakdownRequest(f, source.id, 'confirm-breakdown', {
          requestId: result.requestId,
          sourceVersion: 0,
          tasks: [{ ...result.drafts[0], iterationId: null }],
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await breakdownRequest(f, source.id, 'confirm-breakdown', {
          requestId: result.requestId,
          sourceVersion: 0,
          tasks: [{ ...result.drafts[0], requirementId: newId() }],
        })
      ).statusCode,
    ).toBe(400);
    const response = await breakdownRequest(f, source.id, 'confirm-breakdown', {
      requestId: result.requestId,
      sourceVersion: 0,
      tasks: [result.drafts[0]],
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(
      confirmBreakdownResponse.parse(response.json<unknown>()).createdTasks[0]?.iterationId,
    ).toBe(iterationId);
  });
  it('rejects invalid model output and refuses stale/cancelled source without creating tasks', async () => {
    const f = await fixture();
    await enabled(f);
    const source = await requirement(f);
    fake.handler = () =>
      Promise.resolve({
        content: JSON.stringify(breakdownAnswer(9)),
        usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10 },
        httpStatus: 200,
      });
    expect(
      (
        await breakdownRequest(f, source.id, 'breakdown-requests', {
          sourceVersion: 0,
          messages: breakdownQuestion,
        })
      ).statusCode,
    ).toBe(502);
    await db.requirements.update({ where: { id: source.id }, data: { version: 1 } });
    expect(
      (
        await breakdownRequest(f, source.id, 'breakdown-requests', {
          sourceVersion: 0,
          messages: breakdownQuestion,
        })
      ).statusCode,
    ).toBe(409);
    await db.requirements.update({ where: { id: source.id }, data: { status: 'cancelled' } });
    expect(
      (
        await breakdownRequest(f, source.id, 'breakdown-requests', {
          sourceVersion: 1,
          messages: breakdownQuestion,
        })
      ).statusCode,
    ).toBe(409);
    expect(await db.tasks.count({ where: { tenantId: f.tid } })).toBe(0);
    expect(fake.calls).toHaveLength(1);
  });
  it('rejects a source edit while the model is running and keeps its consumed usage', async () => {
    const f = await fixture();
    await enabled(f);
    const source = await requirement(f),
      held = gate(JSON.stringify(breakdownAnswer(2)));
    const pending = breakdownRequest(f, source.id, 'breakdown-requests', {
      sourceVersion: 0,
      messages: breakdownQuestion,
    });
    await held.started;
    await db.requirements.update({
      where: { id: source.id },
      data: { version: 1, title: 'Updated source' },
    });
    held.release();
    const response = await pending;
    expect(response.statusCode, response.body).toBe(409);
    expect(z.object({ code: z.number() }).parse(response.json<unknown>()).code).toBe(
      errorCodeNumbers.SOURCE_CHANGED,
    );
    expect(
      (await db.aiUsageMonthly.findFirstOrThrow({ where: { tenantId: f.tid } })).totalTokens,
    ).toBe(10n);
  });
  it('confirms the full supported eight-task selection within the transaction budget', async () => {
    const f = await fixture();
    await enabled(f);
    const source = await requirement(f),
      result = await generated(f, source.id, 8);
    const response = await breakdownRequest(f, source.id, 'confirm-breakdown', {
      requestId: result.requestId,
      sourceVersion: 0,
      tasks: result.drafts,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(confirmBreakdownResponse.parse(response.json<unknown>()).createdTasks).toHaveLength(8);
    expect(await db.tasks.count({ where: { tenantId: f.tid } })).toBe(8);
  });
});

async function enableWeekly(f: Fixture, time = false) {
  const p = await enabled(f, time);
  const response = await request(f, 'PATCH', 'features/weekly_report', {
    version: 0,
    enabled: true,
    providerId: p.id,
    model: 'fixture-model',
    contextTokens: 200000,
    maxOutputTokens: 4096,
  });
  expect(response.statusCode, response.body).toBe(200);
  return p;
}
const period = { periodStart: '2026-01-05', periodEnd: '2026-01-09' };
const narrative = {
  summary: 'Based on supplied facts.',
  progress: 'Progress requires review.',
  risks: 'Review rule risks.',
  nextSteps: 'Confirm the next steps with the team.',
};
function weekly(
  f: Fixture,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  payload?: object,
  key = newId(),
  token = f.token,
) {
  return app.inject({
    method,
    url: `/api/tenants/${f.tid}/projects/${f.pid}/${path}`,
    headers: { authorization: 'Bearer ' + token, 'idempotency-key': key },
    ...(payload ? { payload } : {}),
  });
}
async function entry(f: Fixture, taskId: string | null, hours: string, workDate = '2026-01-05') {
  return db.timeEntries.create({
    data: {
      id: newId(),
      tenantId: f.tid,
      projectId: f.pid,
      taskId,
      userId: f.member,
      workDate: new Date(workDate),
      hours,
      note: 'PRIVATE_MEMBER_NOTE_MUST_NOT_LEAVE',
      createdBy: f.member,
      updatedBy: f.member,
    },
  });
}
function reportProvider() {
  fake.handler = () =>
    Promise.resolve({
      content: JSON.stringify(narrative),
      usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10 },
      httpStatus: 200,
    });
}
describe('weekly reports with real HTTP/MySQL and immutable system facts', () => {
  it('returns empty without a provider call/history and rejects future periods', async () => {
    const f = await fixture();
    await enableWeekly(f);
    reportProvider();
    const response = await weekly(f, 'POST', 'weekly-report-requests', period);
    expect(response.statusCode, response.body).toBe(200);
    expect(reportGenerateResponse.parse(response.json<unknown>()).status).toBe('empty');
    expect(fake.calls).toHaveLength(0);
    expect(await db.aiRequests.count({ where: { tenantId: f.tid } })).toBe(0);
    expect(await db.weeklyReports.count({ where: { tenantId: f.tid } })).toBe(0);
    expect(
      (
        await weekly(f, 'POST', 'weekly-report-requests', {
          periodStart: '2099-01-01',
          periodEnd: '2099-01-02',
        })
      ).statusCode,
    ).toBe(400);
  });
  it('generates a shared report from non-task hours, keeps personal notes/unauthorized time outside model input and notifies its creator', async () => {
    const f = await fixture();
    await enableWeekly(f);
    await entry(f, null, '8.00');
    reportProvider();
    const key = newId();
    const response = await weekly(f, 'POST', 'weekly-report-requests', period, key);
    expect(response.statusCode, response.body).toBe(200);
    const result = reportRequestSchema.parse(response.json<unknown>());
    if (!result.reportId) throw new Error('Missing report');
    const report = reportResponseSchema.parse(
      (
        await weekly(
          f,
          'GET',
          'weekly-reports/' + result.reportId,
          undefined,
          newId(),
          f.memberToken,
        )
      ).json<unknown>(),
    );
    expect(report.stats.time.interval).toMatchObject({
      totalHours: '8.00',
      nonTaskHours: '8.00',
      taskHours: '0.00',
    });
    expect(report.contentMd).toContain('非任务 8.00h');
    expect(report.needsHumanReview).toBe(true);
    expect(fake.calls[0]?.input).toContain('未授权');
    expect(fake.calls[0]?.input).not.toContain('PRIVATE_MEMBER_NOTE');
    expect(fake.calls[0]?.input).not.toContain('"totalHours":"8.00"');
    expect(JSON.stringify(report.stats)).not.toContain(f.member);
    expect(
      await db.notifications.count({
        where: { tenantId: f.tid, userId: f.owner, type: 'weekly_report' },
      }),
    ).toBe(1);
    expect((await weekly(f, 'POST', 'weekly-report-requests', period, key)).statusCode).toBe(200);
    expect(fake.calls).toHaveLength(1);
    expect(await db.weeklyReports.count({ where: { tenantId: f.tid } })).toBe(1);
    expect((await weekly(f, 'GET', 'weekly-report-requests/by-key/' + key)).statusCode).toBe(200);
    expect(
      (
        await weekly(
          f,
          'GET',
          'weekly-report-requests/' + result.requestId,
          undefined,
          newId(),
          f.memberToken,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await weekly(
          f,
          'POST',
          'weekly-report-requests',
          { ...period, periodEnd: '2026-01-08' },
          key,
        )
      ).statusCode,
    ).toBe(409);
  });
  it('uses historical end state and deduplicated done/reopen events, and keeps interval/cumulative/cancelled hours distinct', async () => {
    const f = await fixture();
    await enableWeekly(f, true);
    const taskId = newId(),
      cancelledId = newId(),
      missingId = newId();
    await db.tasks.createMany({
      data: [
        {
          code: fixtureCode('T'),
          id: taskId,
          tenantId: f.tid,
          projectId: f.pid,
          title: 'Historical task',
          priority: 'P1',
          status: 'done',
          estimateHours: '2.00',
          createdBy: f.owner,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
        {
          code: fixtureCode('T'),
          id: cancelledId,
          tenantId: f.tid,
          projectId: f.pid,
          title: 'Cancelled',
          priority: 'P2',
          status: 'cancelled',
          estimateHours: '1.00',
          createdBy: f.owner,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
        {
          code: fixtureCode('T'),
          id: missingId,
          tenantId: f.tid,
          projectId: f.pid,
          title: 'No history',
          priority: 'P2',
          status: 'in_progress',
          createdBy: f.owner,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
      ],
    });
    const events = [
      ['todo', null, '2026-01-01T01:00:00Z'],
      ['done', 'todo', '2026-01-06T01:00:00Z'],
      ['todo', 'done', '2026-01-07T01:00:00Z'],
      ['blocked', 'todo', '2026-01-08T01:00:00Z'],
      ['done', 'blocked', '2026-01-12T01:00:00Z'],
    ];
    await db.taskStatusHistory.createMany({
      data: events.map(([toStatus, fromStatus, at], index) => {
        if (!toStatus || !at) throw new Error('Invalid fixture');
        return {
          id: newId(),
          tenantId: f.tid,
          projectId: f.pid,
          taskId,
          taskVersion: index,
          toStatus,
          fromStatus: fromStatus ?? null,
          actorId: f.owner,
          metadata: {},
          createdAt: new Date(at),
        };
      }),
    });
    await entry(f, taskId, '1.00');
    await entry(f, taskId, '5.00', '2026-01-02');
    await entry(f, cancelledId, '3.00');
    reportProvider();
    const response = await weekly(f, 'POST', 'weekly-report-requests', period);
    expect(response.statusCode, response.body).toBe(200);
    const result = reportRequestSchema.parse(response.json<unknown>());
    if (!result.reportId) throw new Error('Missing report');
    const report = reportResponseSchema.parse(
      (await weekly(f, 'GET', 'weekly-reports/' + result.reportId)).json<unknown>(),
    );
    expect(report.stats.progress.tasks).toMatchObject({
      completedCount: 1,
      reopenedCount: 1,
      inProgressCount: 0,
      blockedCount: 1,
      insufficientHistoryCount: 2,
    });
    expect(report.stats.progress.tasks.items[0]).toMatchObject({
      id: taskId,
      statusAtPeriodEnd: 'blocked',
    });
    expect(report.stats.time.interval).toMatchObject({
      totalHours: '4.00',
      taskHours: '1.00',
      cancelledTaskHours: '3.00',
    });
    expect(report.stats.time.cumulative.active).toMatchObject({
      actualHours: '6.00',
      estimateHours: '2.00',
      deviationHours: '4.00',
      deviationApplicable: true,
    });
    expect(report.stats.time.cumulative.unestimated.deviationApplicable).toBe(false);
    expect(fake.calls[0]?.input).toContain('"actualHours":"6.00"');
    await db.timeEntries.updateMany({
      where: { tenantId: f.tid, taskId },
      data: { hours: '2.00' },
    });
    expect(
      reportResponseSchema.parse(
        (await weekly(f, 'GET', 'weekly-reports/' + result.reportId)).json<unknown>(),
      ).stats,
    ).toEqual(report.stats);
  });
  it('returns 202/by-key while running and persists one report despite repeated posts', async () => {
    const f = await fixture();
    await enableWeekly(f);
    await entry(f, null, '1.00');
    const held = gate(JSON.stringify(narrative)),
      key = newId();
    const pending = weekly(f, 'POST', 'weekly-report-requests', period, key);
    await held.started;
    try {
      expect((await weekly(f, 'POST', 'weekly-report-requests', period, key)).statusCode).toBe(202);
      const view = await weekly(f, 'GET', 'weekly-report-requests/by-key/' + key);
      expect(reportRequestSchema.parse(view.json<unknown>()).status).toBe('processing');
      expect(fake.calls).toHaveLength(1);
    } finally {
      held.release();
    }
    expect((await pending).statusCode).toBe(200);
    expect(await db.weeklyReports.count({ where: { tenantId: f.tid } })).toBe(1);
  });
  it('retains successful request keys after report deletion and does not generate again', async () => {
    const f = await fixture();
    await enableWeekly(f);
    await entry(f, null, '1.00');
    reportProvider();
    const key = newId();
    const response = await weekly(f, 'POST', 'weekly-report-requests', period, key),
      result = reportRequestSchema.parse(response.json<unknown>());
    if (!result.reportId) throw new Error('Missing report');
    expect(
      (
        await weekly(
          f,
          'DELETE',
          'weekly-reports/' + result.reportId,
          undefined,
          newId(),
          f.memberToken,
        )
      ).statusCode,
    ).toBe(403);
    const deleteKey = newId();
    expect(
      (await weekly(f, 'DELETE', 'weekly-reports/' + result.reportId, undefined, deleteKey))
        .statusCode,
    ).toBe(204);
    expect(
      (await weekly(f, 'DELETE', 'weekly-reports/' + result.reportId, undefined, deleteKey))
        .statusCode,
    ).toBe(204);
    const replay = await weekly(f, 'POST', 'weekly-report-requests', period, key);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(reportRequestSchema.parse(replay.json<unknown>())).toMatchObject({
      status: 'success',
      resultUnavailable: true,
    });
    expect(fake.calls).toHaveLength(1);
    const list = reportListResponse.parse(
      (await weekly(f, 'GET', 'weekly-reports')).json<unknown>(),
    );
    expect(list.total).toBe(0);
    expect(await db.aiRequests.count({ where: { tenantId: f.tid } })).toBe(1);
  });
  it('keeps failed requests readable and rejects late results after archive even if the project is restored', async () => {
    const f = await fixture();
    await enableWeekly(f);
    await entry(f, null, '1.00');
    const held = gate(JSON.stringify(narrative)),
      key = newId();
    const pending = weekly(f, 'POST', 'weekly-report-requests', period, key);
    await held.started;
    await db.projects.update({ where: { id: f.pid }, data: { status: 'archived' } });
    held.release();
    expect((await pending).statusCode).toBe(409);
    await db.projects.update({ where: { id: f.pid }, data: { status: 'active' } });
    const view = reportRequestSchema.parse(
      (await weekly(f, 'GET', 'weekly-report-requests/by-key/' + key)).json<unknown>(),
    );
    expect(view.status).toBe('invalid');
    expect(await db.weeklyReports.count({ where: { tenantId: f.tid } })).toBe(0);
    expect(
      (
        await db.aiUsageMonthly.findFirstOrThrow({
          where: { tenantId: f.tid, feature: 'weekly_report' },
        })
      ).totalTokens,
    ).toBe(10n);
  });
});

async function enableRisk(f: Fixture, time = false) {
  const p = await enabled(f, time);
  const response = await request(f, 'PATCH', 'features/risk_advice', {
    version: 0,
    enabled: true,
    providerId: p.id,
    model: 'fixture-model',
    contextTokens: 200000,
    maxOutputTokens: 4096,
  });
  expect(response.statusCode, response.body).toBe(200);
}
const advice = {
  riskExplanation: 'The supplied deterministic risk needs review.',
  priority: 'P1',
  actions: ['Confirm the blocker with the owner.'],
  schedulingBasis: 'Deadline and estimates are supplied; remaining effort requires confirmation.',
  questions: ['What is the remaining work?'],
};
async function riskTask(f: Fixture, status = 'blocked') {
  return db.tasks.create({
    data: {
      code: fixtureCode('T'),
      id: newId(),
      tenantId: f.tid,
      projectId: f.pid,
      title: 'Selected task',
      descriptionMd: 'Only selected text ![private](/api/private/never-send-content)',
      priority: 'P1',
      status,
      blockedReason: status === 'blocked' ? 'Dependency needs clarification.' : null,
      estimateHours: '1.00',
      dueDate: new Date('2026-01-01'),
      createdBy: f.owner,
    },
  });
}
function riskBody(id: string, type = 'blocked') {
  return { riskType: type, subjectId: id, dataAsOf: '2026-01-05T00:00:00.000Z' };
}
function adviceProvider() {
  fake.handler = () =>
    Promise.resolve({
      content: JSON.stringify(advice),
      usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10 },
      httpStatus: 200,
    });
}
describe('selected risk advice with real HTTP/MySQL', () => {
  it('uses only the current selected risk, returns temporary advice/basis and never modifies business fields', async () => {
    const f = await fixture();
    await enableRisk(f);
    const task = await riskTask(f);
    adviceProvider();
    const key = newId();
    const response = await weekly(f, 'POST', 'risk-advice-requests', riskBody(task.id), key);
    expect(response.statusCode, response.body).toBe(200);
    const result = riskAdviceResponse.parse(response.json<unknown>());
    if (result.status !== 'success') throw new Error('Expected advice');
    expect(result.advice.priority).toBe('P1');
    expect(result.basedOn).toMatchObject({
      subjectId: task.id,
      subjectVersion: 0,
      refreshRecommended: true,
    });
    expect(fake.calls[0]?.input).not.toContain('/api/private/never-send-content');
    expect(fake.calls[0]?.input).not.toContain('PRIVATE_MEMBER_NOTE');
    expect((await db.tasks.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('blocked');
    expect(
      (await weekly(f, 'POST', 'risk-advice-requests', riskBody(task.id), key)).statusCode,
    ).toBe(409);
    expect(fake.calls).toHaveLength(1);
    expect(
      JSON.stringify(
        (await db.aiRequests.findFirstOrThrow({ where: { tenantId: f.tid } })).requestParamsJson,
      ),
    ).not.toContain('Dependency');
  });
  it('rejects fabricated client facts, no-longer-matching risks, and removed project membership before calling a provider', async () => {
    const f = await fixture();
    await enableRisk(f);
    const task = await riskTask(f, 'todo');
    adviceProvider();
    expect(
      (
        await weekly(f, 'POST', 'risk-advice-requests', {
          ...riskBody(task.id),
          riskText: 'client supplied false risk',
        })
      ).statusCode,
    ).toBe(400);
    const absent = await weekly(f, 'POST', 'risk-advice-requests', riskBody(task.id));
    expect(absent.statusCode, absent.body).toBe(409);
    await db.projectMembers.updateMany({
      where: { tenantId: f.tid, userId: f.owner },
      data: { status: 'removed' },
    });
    expect(
      (await weekly(f, 'POST', 'risk-advice-requests', riskBody(task.id, 'overdue'))).statusCode,
    ).toBe(404);
    expect(fake.calls).toHaveLength(0);
  });
  it('refuses actual-time risk advice until aggregation is authorized and never sends notes/member entries', async () => {
    const f = await fixture();
    await enableRisk(f);
    const task = await riskTask(f, 'todo');
    await entry(f, task.id, '2.00');
    adviceProvider();
    const unavailable = availabilityResponseSchema.parse(
      (await request(f, 'GET', 'availability', undefined, newId(), f.memberToken)).json<unknown>(),
    );
    expect(
      unavailable.features.find((item) => item.feature === 'risk_advice')?.timeBasedAdviceAvailable,
    ).toBe(false);
    expect(
      (await weekly(f, 'POST', 'risk-advice-requests', riskBody(task.id, 'overtime'))).statusCode,
    ).toBe(409);
    expect(fake.calls).toHaveLength(0);
    expect(
      (await request(f, 'PATCH', 'settings', { version: 1, allowTimeAggregationExternal: true }))
        .statusCode,
    ).toBe(200);
    const available = availabilityResponseSchema.parse(
      (await request(f, 'GET', 'availability', undefined, newId(), f.memberToken)).json<unknown>(),
    );
    expect(
      available.features.find((item) => item.feature === 'risk_advice')?.timeBasedAdviceAvailable,
    ).toBe(true);
    const response = await weekly(f, 'POST', 'risk-advice-requests', riskBody(task.id, 'overtime'));
    expect(response.statusCode, response.body).toBe(200);
    const result = riskAdviceResponse.parse(response.json<unknown>());
    if (result.status !== 'success') throw new Error('Expected advice');
    expect(result.basedOn.timeAggregationSent).toBe(true);
    expect(fake.calls[0]?.input).toContain('"actualHours":"2.00"');
    expect(fake.calls[0]?.input).not.toContain('PRIVATE_MEMBER_NOTE');
  });
  it('keeps generation-time basis when source facts change during the request without applying the advice', async () => {
    const f = await fixture();
    await enableRisk(f);
    const task = await riskTask(f),
      held = gate(JSON.stringify(advice));
    const pending = weekly(f, 'POST', 'risk-advice-requests', riskBody(task.id));
    await held.started;
    await db.tasks.update({ where: { id: task.id }, data: { status: 'done', version: 1 } });
    held.release();
    const response = await pending;
    expect(response.statusCode, response.body).toBe(200);
    const result = riskAdviceResponse.parse(response.json<unknown>());
    if (result.status !== 'success') throw new Error('Expected advice');
    expect(result.basedOn.subjectVersion).toBe(0);
    expect((await db.tasks.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('done');
  });
  it('returns 202 for the same operation and invalidates time-dependent late results after external authorization is revoked', async () => {
    const f = await fixture();
    await enableRisk(f, true);
    const task = await riskTask(f, 'todo');
    await entry(f, task.id, '2.00');
    const held = gate(JSON.stringify(advice)),
      key = newId();
    const pending = weekly(f, 'POST', 'risk-advice-requests', riskBody(task.id, 'overtime'), key);
    await held.started;
    try {
      expect(
        (await weekly(f, 'POST', 'risk-advice-requests', riskBody(task.id, 'overtime'), key))
          .statusCode,
      ).toBe(202);
      expect(
        (
          await request(f, 'PATCH', 'settings', {
            version: 1,
            allowTimeAggregationExternal: false,
            confirmAffected: true,
          })
        ).statusCode,
      ).toBe(200);
    } finally {
      held.release();
    }
    expect((await pending).statusCode).toBe(409);
    expect(
      (
        await db.aiUsageMonthly.findFirstOrThrow({
          where: { tenantId: f.tid, feature: 'risk_advice' },
        })
      ).totalTokens,
    ).toBe(10n);
  });
  it('rejects malformed advice without changing business records and records the failed operation', async () => {
    const f = await fixture();
    await enableRisk(f);
    const task = await riskTask(f);
    fake.handler = () =>
      Promise.resolve({
        content: JSON.stringify({ ...advice, execute: { status: 'done' } }),
        usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10 },
        httpStatus: 200,
      });
    const response = await weekly(f, 'POST', 'risk-advice-requests', riskBody(task.id));
    expect(response.statusCode, response.body).toBe(502);
    expect((await db.tasks.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('blocked');
    expect((await db.aiRequests.findFirstOrThrow({ where: { tenantId: f.tid } })).status).toBe(
      'failed',
    );
  });
});
describe('weekly failed request lookup', () => {
  it('returns a Problem on a failed POST and a normal failed resource on by-key GET', async () => {
    const f = await fixture();
    await enableWeekly(f);
    await entry(f, null, '1.00');
    const key = newId();
    fake.handler = () => Promise.reject(new AiProviderError('AI_PROVIDER_AUTH_FAILED', false, 401));
    const response = await weekly(f, 'POST', 'weekly-report-requests', period, key);
    expect(response.statusCode, response.body).toBe(502);
    const problem = z.object({ aiRequestId: z.uuid() }).parse(response.json<unknown>());
    const lookup = await weekly(f, 'GET', 'weekly-report-requests/by-key/' + key);
    expect(lookup.statusCode).toBe(200);
    expect(reportRequestSchema.parse(lookup.json<unknown>())).toMatchObject({
      requestId: problem.aiRequestId,
      status: 'failed',
      errorCode: 'AI_PROVIDER_AUTH_FAILED',
    });
    expect(await db.weeklyReports.count({ where: { tenantId: f.tid } })).toBe(0);
  });
});

describe('AI final commit deadline', () => {
  it('rolls back every business write if the final deadline condition no longer holds', async () => {
    const f = await fixture();
    await enabled(f);
    await expect(
      app.get(AiService).generate(f.actor, f.tid, {
        feature: 'breakdown',
        projectId: f.pid,
        key: newId(),
        params: {},
        variables: {
          requirement: 'Only this requirement',
          project: 'Only this project',
          linked_tasks: 'None',
        },
        outputSchema: z.object({ ok: z.literal(true) }),
        outputInstructions: 'Return {"ok":true}.',
        commit: async (tx, _output, context) => {
          await tx.auditLogs.create({
            data: {
              id: newId(),
              tenantId: f.tid,
              actorUserId: f.owner,
              action: 'ai.deadline.must_rollback',
              objectType: 'ai_request',
              objectId: context.requestId,
              result: 'success',
              metadata: {},
            },
          });
          await tx.aiRequests.update({
            where: { id: context.requestId },
            data: { deadlineAt: new Date(Date.now() - 1000) },
          });
        },
      }),
    ).rejects.toBeInstanceOf(HttpException);
    expect(
      await db.auditLogs.count({ where: { tenantId: f.tid, action: 'ai.deadline.must_rollback' } }),
    ).toBe(0);
    const row = await db.aiRequests.findFirstOrThrow({ where: { tenantId: f.tid } });
    expect(row).toMatchObject({ status: 'failed', errorCode: 'AI_TIMEOUT' });
    expect(
      (await db.aiUsageMonthly.findFirstOrThrow({ where: { tenantId: f.tid } })).totalTokens,
    ).toBe(10n);
  });
});
