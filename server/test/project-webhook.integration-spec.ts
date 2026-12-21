import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import { projectWebhookResponse } from '../src/modules/projects/dto/project-webhook.dto.js';
import { requirementResponse } from '../src/modules/requirements/dto/requirements.dto.js';
import { RequirementWebhookJob } from '../src/modules/projects/requirement-webhook.job.js';
import { newId } from '../src/common/utils/id.js';

let f: ScopedFixture;
const wecom = 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=test-secret';
const feishu = 'https://open.feishu.cn/open-apis/bot/v2/hook/test-only';
const post = vi.fn<typeof fetch>();
beforeAll(async () => {
  f = await scopedFixture();
  f.app.get(ConfigService).set('PROJECT_WEBHOOK_KEY', randomBytes(32).toString('hex'));
  vi.stubGlobal('fetch', post);
});
afterAll(async () => {
  vi.unstubAllGlobals();
  if (f) {
    await f.db.jobs.deleteMany({
      where: {
        type: 'requirement_webhook',
        payloadJson: { path: '$.tenantId', equals: f.tenantId },
      },
    });
    await f.cleanup();
  }
});

it('protects project credentials and queues only eligible revisions, rechecking the target before delivery', async () => {
  const { db, leader, member, outsider, tenantId, projectId } = f;
  const settings = '/webhook';
  const save = (version: number, webhookUrl: string) =>
    f.request(leader, 'PATCH', settings, { version, enabled: true, webhookUrl });
  const read = async () =>
    projectWebhookResponse.parse((await f.request(leader, 'GET', settings)).json());
  expect((await f.request(leader, 'GET', '/management')).json()).toMatchObject({
    canManageWebhook: true,
  });
  expect(await read()).toMatchObject({
    enabled: false,
    version: 0,
    provider: null,
    available: true,
  });
  expect((await f.request(member, 'GET', settings)).statusCode).toBe(403);
  expect(
    (await f.request(member, 'PATCH', settings, { version: 0, enabled: true, webhookUrl: wecom }))
      .statusCode,
  ).toBe(403);
  expect(
    (await f.request(outsider, 'POST', settings + '/test', { version: 0, webhookUrl: wecom }))
      .statusCode,
  ).toBe(404);
  expect((await save(0, wecom + '&other=1')).statusCode).toBe(400);
  expect(post).not.toHaveBeenCalled();
  const saves = await Promise.all([save(0, wecom), save(0, wecom)]);
  expect(saves.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  expect(saves.map((r) => r.body).join()).not.toContain('test-secret');
  expect(await read()).toMatchObject({ provider: 'wecom', version: 1 });
  const stored = await db.projectWebhook.findFirstOrThrow({ where: { tenantId, projectId } });
  expect(stored.encryptedUrl).not.toContain('test-secret');
  await db.projectMembers.updateMany({
    where: { tenantId, projectId, userId: member.userId },
    data: { role: 'admin' },
  });
  post.mockResolvedValueOnce(Response.json({ code: 0 }));
  const test = await f.request(member, 'POST', settings + '/test', {
    version: 1,
    webhookUrl: feishu,
  });
  expect(test.json()).toEqual({ result: 'accepted' });
  expect(post.mock.calls[0]?.[0]).toBe(feishu);
  expect(post.mock.calls[0]?.[1]?.redirect).toBe('manual');
  expect(post.mock.calls[0]?.[1]?.body).toContain('msg_type');
  expect((await read()).provider).toBe('wecom');
  const created = await f.request(leader, 'POST', '/requirements', {
    title: 'Sensitive title',
    descriptionMd: 'internal',
  });
  const req = requirementResponse.parse(created.json());
  const path = '/requirements/' + req.id;
  const edit = async (version: number) => {
    const r = await f.request(leader, 'PATCH', path, {
      version,
      descriptionMd: 'internal ' + version,
    });
    expect(r.statusCode, r.body).toBe(200);
  };
  const where = { dedupeKey: 'requirement_webhook:' + req.id + ':1' };
  await edit(0);
  expect(await db.jobs.count({ where })).toBe(0);
  await db.requirements.update({ where: { id: req.id }, data: { status: 'confirmed' } });
  await edit(1);
  const first = await db.jobs.findUniqueOrThrow({ where });
  expect(first.runAt.getTime() - first.createdAt.getTime()).toBe(300000);
  await db.jobs.update({
    where,
    data: { createdAt: new Date(first.createdAt.getTime() - 12 * 60000) },
  });
  await edit(2);
  const batch = await db.jobs.findUniqueOrThrow({ where });
  expect(batch.id).toBe(first.id);
  expect(batch.runAt.getTime() - batch.createdAt.getTime()).toBe(900000);
  expect(batch.payloadJson).toMatchObject({
    firstRevision: 2,
    lastRevision: 3,
    categories: ['需求描述'],
  });
  expect(JSON.stringify(batch.payloadJson)).not.toContain('internal');
  expect(batch.maxAttempts).toBe(1);
  const attempt = (id: string) =>
    f.app
      .get(RequirementWebhookJob)
      .handler()
      .run(batch.payloadJson, {
        id,
        runToken: newId(),
        signal: AbortSignal.timeout(10000),
      });
  post.mockResolvedValueOnce(Response.json({ errcode: 0 }));
  const accepted = await attempt(batch.id);
  if (!accepted) throw new Error('Expected delivery callback');
  await db.$transaction(accepted);
  expect(post.mock.calls[1]?.[0]).toBe(wecom);
  const message = post.mock.calls[1]?.[1]?.body;
  expect(message).toContain(path);
  expect(message).not.toMatch(/Sensitive|internal|test-secret/);
  expect((await read()).lastDelivery).toBe('accepted');

  // A worker can exit after the POST but before its final transaction commits.
  post.mockResolvedValueOnce(Response.json({ errcode: 0 }));
  const delayed = await attempt(newId());
  if (!delayed) throw new Error('Expected delayed callback');
  expect((await read()).lastDelivery).toBe('unknown');
  post.mockResolvedValueOnce(Response.json({ errcode: 1 }));
  const latest = await attempt(newId());
  if (!latest) throw new Error('Expected newer callback');
  await db.$transaction(latest);
  await db.$transaction(delayed);
  expect((await read()).lastDelivery).toBe('rejected');
  expect((await save(1, feishu)).statusCode).toBe(200);
  expect(await attempt(newId())).toBeUndefined();
  expect(post).toHaveBeenCalledTimes(4);
  const disabled = await f.request(leader, 'PATCH', settings, { version: 2, enabled: false });
  expect(disabled.json()).toMatchObject({ version: 3, enabled: false, provider: 'feishu' });
  await edit(3);
  expect(
    await db.jobs.count({ where: { dedupeKey: 'requirement_webhook:' + req.id + ':3' } }),
  ).toBe(0);
  await db.projects.update({ where: { id: projectId }, data: { status: 'archived' } });
  expect((await f.request(leader, 'POST', settings + '/test', { version: 3 })).statusCode).toBe(
    409,
  );
  expect((await save(3, wecom)).statusCode).toBe(409);
  expect(post).toHaveBeenCalledTimes(4);
}, 60000);
