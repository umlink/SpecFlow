import {
  reportStreamEvent,
  riskAdviceStreamEvent,
} from '../src/modules/ai/dto/generation-stream.dto.js';
import { todayIn } from '../src/common/utils/calendar.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { AiProvider, AiProviderError } from '../src/infrastructure/ai/ai-provider.js';
import type { ProviderCall, ProviderResult } from '../src/infrastructure/ai/ai-provider.js';
import { AiRuntime } from '../src/infrastructure/ai/ai-runtime.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { newId } from '../src/common/utils/id.js';
import { fixtureCode } from './support/business-code.js';
import {
  analysisConversation,
  analysisStreamEvent,
} from '../src/modules/ai/dto/requirement-analysis.dto.js';
import type { z } from 'zod';
import { breakdownStreamEvent } from '../src/modules/ai/dto/breakdown.dto.js';

let f: ScopedFixture,
  origin = '',
  token = '';
type Event = z.infer<typeof analysisStreamEvent>;
type Handler = (
  call: ProviderCall,
  progress?: (text: string) => Promise<void>,
) => Promise<ProviderResult>;
const answer = {
  content: '{"answerMd":"正式回答","citations":[]}',
  usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
  httpStatus: 200,
};
let handler: Handler = async (_call, progress) => {
  await progress?.('{"answerMd":"临时预览');
  return answer;
};
let modelCalls = 0;
beforeAll(async () => {
  f = await scopedFixture();
  const config = f.app.get(ConfigService);
  config.set('AI_ENCRYPTION_KEY', randomBytes(32).toString('base64'));
  config.set('AI_ALLOWED_ORIGINS', '["https://model.example.test"]');
  config.set(
    'AI_MODEL_LIMITS_JSON',
    JSON.stringify([
      {
        origin: 'https://model.example.test',
        model: 'fixture',
        contextTokens: 100000,
        maxOutputTokens: 4096,
      },
    ]),
  );
  await f.db.tenantSettings.update({ where: { tenantId: f.tenantId }, data: { aiEnabled: true } });
  const pid = newId();
  await f.db.aiProviders.create({
    data: {
      id: pid,
      tenantId: f.tenantId,
      name: 'Streaming fixture',
      baseUrl: 'https://model.example.test/v1',
      enabled: true,
      ...f.app.get(AiRuntime).encrypt('test-only-key', f.tenantId, pid),
    },
  });
  await f.db.aiFeatureConfigs.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      feature: 'requirement_analysis',
      enabled: true,
      providerId: pid,
      model: 'fixture',
    },
  });
  await f.db.aiFeatureConfigs.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      feature: 'breakdown',
      enabled: true,
      providerId: pid,
      model: 'fixture',
    },
  });
  for (const feature of ['weekly_report', 'risk_advice'])
    await f.db.aiFeatureConfigs.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        feature,
        enabled: true,
        providerId: pid,
        model: 'fixture',
      },
    });
  vi.spyOn(f.app.get(AiProvider), 'complete').mockImplementation((call, progress) => {
    modelCalls++;
    return handler(call, progress);
  });
  await f.app.listen(0, '127.0.0.1');
  origin = await f.app.getUrl();
  token = (await f.app.get(AuthService).issueAccess(f.leader, f.tenantId)).accessToken;
});
const taskOutput = {
  assessment: [
    {
      requirement: '登录校验',
      coverage: 'uncovered',
      taskIds: [],
      sourceIds: ['brief'],
      explanation: '需要补足输入边界',
    },
  ],
  questions: ['是否限制重试次数？'],
  drafts: [
    {
      title: '新增输入校验',
      descriptionMd: '实现验收边界',
      priority: 'P1',
      estimateHours: '2.00',
      sourceIds: ['brief'],
    },
  ],
};
async function breakdownScenario() {
  const s = await scenario();
  const path = `/requirements/${s.rid}/breakdown-requests`;
  const stream = () =>
    fetch(`${origin}/api/tenants/${f.tenantId}/projects/${f.projectId}${path}/stream`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'idempotency-key': s.key,
      },
      body: JSON.stringify({ sourceVersion: 0, selectedPrds: [] }),
    });
  return { ...s, path, stream };
}
describe('breakdown streaming with real HTTP/MySQL and model stub', () => {
  it('previews partial tasks before completion and creates only after a valid explicit confirmation', async () => {
    const s = await breakdownScenario();
    handler = async (_call, progress) => {
      await progress?.(
        '{"assessment":[],"questions":[],"drafts":[{"title":"正在拆出的任务","descriptionMd":"逐步生成',
      );
      expect(await f.db.tasks.count({ where: { requirementId: s.rid } })).toBe(0);
      return { ...answer, content: JSON.stringify(taskOutput) };
    };
    const frames = (await (await s.stream()).text())
      .split('\n\n')
      .filter((frame) => frame.startsWith('data: '))
      .map((frame) => breakdownStreamEvent.parse(JSON.parse(frame.slice(6))));
    expect(frames.map((frame) => frame.type)).toEqual(['started', 'preview', 'completed']);
    expect(frames[1]).toMatchObject({
      type: 'preview',
      progress: { drafts: [{ title: '正在拆出的任务', descriptionMd: '逐步生成' }] },
    });
    const completed = frames.find((frame) => frame.type === 'completed');
    if (completed?.type !== 'completed' || completed.result.status !== 'success')
      throw new Error('Missing validated drafts');
    expect(await f.db.tasks.count({ where: { requirementId: s.rid } })).toBe(0);
    const result = completed.result;
    const status = await f.request(f.leader, 'GET', `${s.path}/by-key/${s.key}`);
    expect(status.json<unknown>()).toMatchObject({ status: 'success', resultUnavailable: true });
    const foreign = await f.request(f.member, 'GET', `${s.path}/by-key/${s.key}`);
    expect(foreign.statusCode).toBe(404);
    const confirm = await f.request(f.leader, 'POST', `/requirements/${s.rid}/confirm-breakdown`, {
      requestId: result.requestId,
      sourceVersion: 0,
      tasks: [
        {
          title: '新增输入校验',
          descriptionMd: '实现验收边界',
          priority: 'P1',
          estimateHours: '2.00',
        },
      ],
    });
    expect(confirm.statusCode, confirm.body).toBe(200);
    expect(await f.db.tasks.count({ where: { requirementId: s.rid } })).toBe(1);
  });
  it('invalidates streamed task drafts when source changes and rejects confirmation', async () => {
    const s = await breakdownScenario();
    let requestId = '';
    handler = async (_call, progress) => {
      await progress?.('{"drafts":[{"title":"暂时草稿');
      const row = await f.db.aiRequests.findFirstOrThrow({
        where: { tenantId: f.tenantId, requestKey: s.key },
      });
      requestId = row.id;
      await f.db.requirements.update({ where: { id: s.rid }, data: { version: { increment: 1 } } });
      return { ...answer, content: JSON.stringify(taskOutput) };
    };
    const text = await (await s.stream()).text();
    expect(text).toContain('"type":"preview"');
    expect(text).toContain('"type":"error"');
    expect(text).not.toContain('"type":"completed"');
    const confirm = await f.request(f.leader, 'POST', `/requirements/${s.rid}/confirm-breakdown`, {
      requestId,
      sourceVersion: 0,
      tasks: [{ title: 'MUST_NOT_CREATE' }],
    });
    expect(confirm.statusCode).toBe(409);
    expect(await f.db.tasks.count({ where: { requirementId: s.rid } })).toBe(0);
  });
  it('cancels only the caller request and never permits late output to create tasks', async () => {
    const s = await breakdownScenario();
    handler = async (_call, progress) => {
      await progress?.('{"drafts":[{"title":"停止前的草稿');
      const row = await f.db.aiRequests.findFirstOrThrow({
        where: { tenantId: f.tenantId, requestKey: s.key },
      });
      expect((await f.request(f.member, 'POST', `${s.path}/${row.id}/cancel`)).statusCode).toBe(
        404,
      );
      const stop = await f.request(f.leader, 'POST', `${s.path}/${row.id}/cancel`);
      expect(stop.statusCode).toBe(200);
      expect(stop.json<unknown>()).toMatchObject({ status: 'invalid', errorCode: 'AI_CANCELLED' });
      return { ...answer, content: JSON.stringify(taskOutput) };
    };
    const text = await (await s.stream()).text();
    expect(text).toContain('"type":"error"');
    expect(text).not.toContain('"type":"completed"');
    expect(await f.db.tasks.count({ where: { requirementId: s.rid } })).toBe(0);
  });
});
afterAll(async () => {
  if (!f) return;
  await f.db.requirementAiMessages.deleteMany({ where: { tenantId: f.tenantId } });
  await f.db.requirementAiConversations.deleteMany({ where: { tenantId: f.tenantId } });
  await f.cleanup();
});
async function scenario() {
  const rid = newId();
  await f.db.requirements.create({
    data: {
      id: rid,
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: fixtureCode('R'),
      title: 'Streaming test',
      priority: 'P2',
      createdBy: f.leader.userId,
    },
  });
  const path = `/requirements/${rid}/analysis-conversations`;
  const response = await f.request(f.leader, 'POST', path, {});
  expect(response.statusCode, response.body).toBe(201);
  const conv = analysisConversation.parse(response.json<unknown>());
  const messages = `${path}/${conv.id}/messages`;
  const body = {
    conversationVersion: conv.version,
    question: '分析',
    context: { mode: 'all', requirementVersion: 0, prdVersion: 0 },
  };
  const key = newId();
  const stream = async (signal?: AbortSignal) =>
    fetch(`${origin}/api/tenants/${f.tenantId}/projects/${f.projectId}${messages}/stream`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'idempotency-key': key,
      },
      body: JSON.stringify(body),
      signal,
    });
  return { rid, conv, messages, body, key, stream };
}
function events(text: string): Event[] {
  return text
    .split('\n\n')
    .filter((frame) => frame.startsWith('data: '))
    .map((frame) => analysisStreamEvent.parse(JSON.parse(frame.slice(6))));
}
async function assistant(cid: string) {
  return f.db.requirementAiMessages.findFirstOrThrow({
    where: { conversationId: cid, role: 'assistant' },
  });
}

describe('real HTTP SSE and dedicated MySQL lifecycle (model stub)', () => {
  it('delivers preview before commit; completes once and replays without a second model call', async () => {
    const s = await scenario();
    const before = modelCalls;
    let finish: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    handler = async (_call, progress) => {
      await progress?.('{"answerMd":"临时预览');
      await gate;
      return answer;
    };
    const response = await s.stream();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(response.headers.get('x-accel-buffering')).toBe('no');
    const reader = response.body?.getReader();
    if (!reader) throw new Error('No stream');
    let text = '';
    const decoder = new TextDecoder();
    try {
      while (!text.includes('临时预览')) {
        const part = await reader.read();
        if (part.done) throw new Error('Closed before preview');
        text += decoder.decode(part.value);
      }
      expect(await assistant(s.conv.id)).toMatchObject({ status: 'pending', contentMd: '' });
    } finally {
      finish?.();
    }
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      text += decoder.decode(part.value);
    }
    expect(events(text).map((e) => e.type)).toEqual(['started', 'preview', 'completed']);
    expect(await assistant(s.conv.id)).toMatchObject({
      status: 'completed',
      contentMd: '正式回答',
    });
    const replay = await s.stream();
    expect(events(await replay.text())).toMatchObject([
      { type: 'completed', result: { status: 'success' } },
    ]);
    expect(modelCalls - before).toBe(1);
  });
  it('rejects a non-owner before streaming and invalidates a changed source after a preview', async () => {
    const s = await scenario();
    const forbidden = await f.request(f.member, 'POST', s.messages + '/stream', s.body);
    expect(forbidden.statusCode).toBe(404);
    expect(forbidden.headers['content-type']).toContain('application/json');
    handler = async (_call, progress) => {
      await progress?.('{"answerMd":"已发送的预览');
      await f.db.requirements.update({ where: { id: s.rid }, data: { version: { increment: 1 } } });
      await delay(260);
      await progress?.('{"answerMd":"不得继续输出的内容');
      return answer;
    };
    const frames = events(await (await s.stream()).text());
    expect(frames.map((e) => e.type)).toEqual(['started', 'preview', 'error']);
    expect(JSON.stringify(frames)).not.toContain('不得继续输出');
    expect(await assistant(s.conv.id)).toMatchObject({ status: 'invalid', contentMd: '' });
  });
  it('stops on durable cancellation without committing the late answer', async () => {
    const s = await scenario();
    handler = async (_call, progress) => {
      await progress?.('{"answerMd":"临时');
      const active = await f.db.requirementAiConversations.findUniqueOrThrow({
        where: { id: s.conv.id },
      });
      const cancelled = await f.request(
        f.leader,
        'POST',
        `/requirements/${s.rid}/analysis-conversations/${s.conv.id}/requests/${active.inFlightRequestId}/cancel`,
      );
      expect(cancelled.statusCode).toBe(201);
      return answer;
    };
    const frames = events(await (await s.stream()).text());
    expect(frames.at(-1)?.type).toBe('error');
    expect(await assistant(s.conv.id)).toMatchObject({ status: 'cancelled', contentMd: '' });
    const request = await f.db.aiRequests.findFirstOrThrow({
      where: { requestKey: s.key, tenantId: f.tenantId },
    });
    expect(request.status).toBe('invalid');
    expect(
      await f.db.aiAttempts.findFirst({
        where: { aiRequestId: request.id, finishedAt: { not: null } },
      }),
    ).not.toBeNull();
  });
  it.each(['archive', 'disable-feature', 'revoke-project'] as const)(
    'stops new preview and rejects commit after %s',
    async (change) => {
      const s = await scenario();
      const membership = await f.db.projectMembers.findFirstOrThrow({
        where: { projectId: f.projectId, userId: f.leader.userId },
      });
      handler = async (_call, progress) => {
        await progress?.('{"answerMd":"允许时的预览');
        if (change === 'archive')
          await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
        else if (change === 'disable-feature')
          await f.db.aiFeatureConfigs.updateMany({
            where: { tenantId: f.tenantId, feature: 'requirement_analysis' },
            data: { enabled: false },
          });
        else await f.db.projectMembers.delete({ where: { id: membership.id } });
        await delay(260);
        await progress?.('{"answerMd":"MUST_NOT_LEAK');
        return answer;
      };
      try {
        const frames = events(await (await s.stream()).text());
        expect(frames.map((e) => e.type)).toEqual(['started', 'preview', 'error']);
        expect(JSON.stringify(frames)).not.toContain('MUST_NOT_LEAK');
        expect(await assistant(s.conv.id)).toMatchObject({ status: 'invalid', contentMd: '' });
      } finally {
        if (change === 'archive')
          await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
        else if (change === 'disable-feature')
          await f.db.aiFeatureConfigs.updateMany({
            where: { tenantId: f.tenantId, feature: 'requirement_analysis' },
            data: { enabled: true },
          });
        else await f.db.projectMembers.create({ data: membership });
      }
    },
  );
  it('aborts the model and records cancellation when the client disconnects', async () => {
    const s = await scenario();
    const controller = new AbortController();
    handler = async (call, progress) => {
      await progress?.('{"answerMd":"临时');
      await new Promise<void>((resolve) => {
        if (call.signal.aborted) resolve();
        else call.signal.addEventListener('abort', () => resolve(), { once: true });
      });
      throw new AiProviderError('AI_TIMEOUT', true);
    };
    const response = await s.stream(controller.signal);
    const reader = response.body?.getReader();
    if (!reader) throw new Error('No stream');
    let text = '';
    while (!text.includes('preview')) {
      const part = await reader.read();
      if (part.done) throw new Error('No preview');
      text += new TextDecoder().decode(part.value);
    }
    controller.abort();
    await reader.cancel().catch(() => undefined);
    await vi.waitFor(
      async () => {
        expect(await assistant(s.conv.id)).toMatchObject({ status: 'cancelled', contentMd: '' });
      },
      { timeout: 10000 },
    );
    expect(
      await f.db.aiRequests.findFirstOrThrow({
        where: { requestKey: s.key, tenantId: f.tenantId },
      }),
    ).toMatchObject({ status: 'invalid', errorCode: 'AI_CANCELLED' });
  });
  it('clears preview before a bounded retry and rejects invalid final citations', async () => {
    const s = await scenario();
    let attempts = 0;
    handler = async (_call, progress) => {
      attempts++;
      await progress?.('{"answerMd":"' + (attempts === 1 ? 'first' : 'second'));
      if (attempts === 1) throw new AiProviderError('UPSTREAM_ERROR', true, 503);
      return {
        ...answer,
        content: '{"answerMd":"bad citation","citations":[{"sourceId":"invented"}]}',
      };
    };
    const frames = events(await (await s.stream()).text());
    expect(frames.map((e) => e.type)).toEqual(['started', 'preview', 'reset', 'preview', 'error']);
    expect(attempts).toBe(2);
    expect(await assistant(s.conv.id)).toMatchObject({ status: 'failed', contentMd: '' });
  });
});

describe('weekly report and risk streaming, real HTTP/MySQL', () => {
  async function seedReportableTime() {
    await f.db.timeEntries.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        projectId: f.projectId,
        userId: f.leader.userId,
        workDate: new Date(todayIn('Asia/Shanghai')),
        hours: '1.00',
        createdBy: f.leader.userId,
        updatedBy: f.leader.userId,
      },
    });
  }
  const narrative = {
    summary: 'Summary',
    progress: 'Progress',
    risks: 'Risks',
    nextSteps: 'Next steps',
  };
  const advice = {
    riskExplanation: 'Risk',
    priority: 'P2',
    actions: ['Review scope'],
    schedulingBasis: 'Check dates',
    questions: [],
  };
  async function stream(path: string, body: object, key: string) {
    return fetch(`${origin}/api/tenants/${f.tenantId}/projects/${f.projectId}${path}/stream`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'idempotency-key': key,
      },
      body: JSON.stringify(body),
    });
  }
  it('previews reports before saving and replays one durable report after stream completion', async () => {
    await seedReportableTime();
    const key = newId(),
      today = todayIn('Asia/Shanghai'),
      body = { periodStart: today, periodEnd: today };
    const before = await f.db.weeklyReports.count({ where: { tenantId: f.tenantId } });
    const calls = modelCalls;
    handler = async (_call, progress) => {
      await progress?.('{"summary":"Live report');
      expect(await f.db.weeklyReports.count({ where: { tenantId: f.tenantId } })).toBe(before);
      return { ...answer, content: JSON.stringify(narrative) };
    };
    const response = await stream('/weekly-report-requests', body, key);
    const frames = (await response.text())
      .split('\n\n')
      .filter((frame) => frame.startsWith('data: '))
      .map((frame) => reportStreamEvent.parse(JSON.parse(frame.slice(6))));
    expect(frames.map((frame) => frame.type)).toEqual(['started', 'preview', 'completed']);
    expect(frames[1]).toMatchObject({ type: 'preview', progress: { summary: 'Live report' } });
    expect(await f.db.weeklyReports.count({ where: { tenantId: f.tenantId } })).toBe(before + 1);
    const replay = await f.request(f.leader, 'POST', '/weekly-report-requests', body, key);
    expect(replay.statusCode).toBe(200);
    expect(modelCalls - calls).toBe(1);
    expect(
      (await f.request(f.member, 'GET', `/weekly-report-requests/by-key/${key}`)).statusCode,
    ).toBe(404);
  });
  it('cancels report generation without committing a partial report', async () => {
    await seedReportableTime();
    const key = newId(),
      today = todayIn('Asia/Shanghai');
    const before = await f.db.weeklyReports.count({ where: { tenantId: f.tenantId } });
    handler = async (_call, progress) => {
      await progress?.('{"summary":"Do not save');
      const row = await f.db.aiRequests.findFirstOrThrow({
        where: { tenantId: f.tenantId, requestKey: key },
      });
      expect(
        (await f.request(f.member, 'POST', `/weekly-report-requests/${row.id}/cancel`)).statusCode,
      ).toBe(404);
      expect(
        (await f.request(f.leader, 'POST', `/weekly-report-requests/${row.id}/cancel`)).statusCode,
      ).toBe(200);
      return { ...answer, content: JSON.stringify(narrative) };
    };
    const text = await (
      await stream('/weekly-report-requests', { periodStart: today, periodEnd: today }, key)
    ).text();
    expect(text).toContain('"type":"error"');
    expect(text).not.toContain('"type":"completed"');
    expect(await f.db.weeklyReports.count({ where: { tenantId: f.tenantId } })).toBe(before);
  });
  it('streams temporary risk advice and keeps the final advice out of persistent request storage', async () => {
    const id = newId();
    await f.db.tasks.create({
      data: {
        id,
        tenantId: f.tenantId,
        projectId: f.projectId,
        code: fixtureCode('T'),
        title: 'Blocked task',
        status: 'blocked',
        blockedReason: 'Waiting',
        priority: 'P2',
        createdBy: f.leader.userId,
      },
    });
    const key = newId(),
      body = { riskType: 'blocked', subjectId: id, dataAsOf: new Date().toISOString() };
    handler = async (_call, progress) => {
      await progress?.('{"riskExplanation":"Live advice');
      return { ...answer, content: JSON.stringify(advice) };
    };
    const frames = (await (await stream('/risk-advice-requests', body, key)).text())
      .split('\n\n')
      .filter((frame) => frame.startsWith('data: '))
      .map((frame) => riskAdviceStreamEvent.parse(JSON.parse(frame.slice(6))));
    expect(frames.map((frame) => frame.type)).toEqual(['started', 'preview', 'completed']);
    expect(
      (await f.request(f.member, 'GET', `/risk-advice-requests/by-key/${key}`)).statusCode,
    ).toBe(404);
    expect(
      (await f.request(f.leader, 'GET', `/risk-advice-requests/by-key/${key}`)).json<unknown>(),
    ).toMatchObject({ status: 'success', resultUnavailable: true });
    expect(await f.db.tasks.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: 'blocked',
      version: 0,
    });
  });
});
