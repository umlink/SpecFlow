import { ConfigService } from '@nestjs/config';
import { afterEach, expect, it, vi } from 'vitest';
import { ProjectWebhookClient } from './project-webhook-client.js';
import { providerOf } from './dto/project-webhook.dto.js';
import { notificationCategories } from './requirement-webhook.job.js';

afterEach(() => vi.unstubAllGlobals());

it('only includes allowed events and never copies clarification text or filenames', () => {
  const change = {
    sourceKind: 'requirement',
    action: 'update',
    changedFields: ['优先级', '负责人', '所属迭代', '状态', '提出待明确项：secret', 'title'],
  } as const;
  expect(notificationCategories('confirmed', change)).toEqual([]);
  expect(
    notificationCategories('in_progress', {
      ...change,
      changedFields: ['确认待明确项：secret', 'acceptanceCriteriaMd'],
    }),
  ).toEqual(['已确认规则', '验收标准']);
  expect(notificationCategories('draft', { ...change, sourceKind: 'prd' })).toEqual([]);
  expect(
    notificationCategories('confirmed', { ...change, sourceKind: 'prd', action: 'delete' }),
  ).toEqual(['PRD']);
  expect(
    notificationCategories('done', {
      ...change,
      sourceKind: 'prototype',
      sourceName: 'secret.zip',
    }),
  ).toEqual(['交互稿']);
  expect(
    notificationCategories('cancelled', {
      ...change,
      lifecycle: 'cancel',
      previousStatus: 'confirmed',
    }),
  ).toEqual(['需求取消']);
  expect(notificationCategories('draft', { ...change, lifecycle: 'reopen' })).toEqual(['需求重开']);
});

it('limits outbound targets and distinguishes rejection from unknown outcomes without retry', async () => {
  const url = 'https://open.feishu.cn/open-apis/bot/v2/hook/test-id';
  for (const bad of [
    url + '?extra=true',
    url + '#extra',
    url + '/extra',
    url.replace('https:', 'http:'),
    url.replace('cn/', 'cn:8080/'),
    url.replace('cn/', 'cn.example/'),
    url.replace('//', '//user@'),
  ])
    expect(providerOf(bad)).toBeNull();
  const mock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ code: 42 }))
    .mockRejectedValueOnce(new Error('timeout'))
    .mockResolvedValueOnce(Response.json({ errcode: 0 }));
  vi.stubGlobal('fetch', mock);
  const client = new ProjectWebhookClient(
    new ConfigService({ PROJECT_WEBHOOK_KEY: '1'.repeat(64) }),
  );
  const scope = { tenantId: 'tenant', projectId: 'project' };
  const encrypted = client.encrypt(scope, url);
  expect(client.decrypt({ ...scope, projectId: 'other' }, encrypted)).toBeNull();
  expect(await client.send(url, 'test')).toBe('rejected');
  expect(await client.send(url, 'test')).toBe('unknown');
  expect(await client.send(url, 'test')).toBe('unknown');
  expect(mock).toHaveBeenCalledTimes(3);
});
