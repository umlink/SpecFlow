import { createServer } from 'node:http';
import type { ServerResponse } from 'node:http';
import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

const project = '00000000-0000-4000-8000-000000000010';
const requirement = '00000000-0000-4000-8000-000000000012';
const cid = '00000000-0000-4000-8000-000000000031';
const rid = '00000000-0000-4000-8000-000000000032';
const mid = '00000000-0000-4000-8000-000000000033';
for (const width of [1440, 1280, 1024]) {
  test(`real chunked transport with Mock data: preview, save and stop at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const state = await mockApi(page);
    let completed = false,
      stopped = false;
    let breakdown = false,
      createdTasks = 0;
    let active: ServerResponse | undefined;
    const emit = (value: unknown) => active?.write(`data: ${JSON.stringify(value)}\n\n`);
    const server = createServer((request, response) => {
      response.setHeader('Access-Control-Allow-Origin', 'http://127.0.0.1:5173');
      response.setHeader('Access-Control-Allow-Credentials', 'true');
      response.setHeader(
        'Access-Control-Allow-Headers',
        'authorization,content-type,idempotency-key',
      );
      if (request.method === 'OPTIONS') {
        response.writeHead(204);
        response.end();
        return;
      }
      request.resume();
      request.on('end', () => {
        active = response;
        response.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-store',
        });
        emit({ type: 'started', requestId: rid });
        if (breakdown)
          emit({
            type: 'preview',
            text: '正在检查已有任务覆盖，先列出登录输入边界。',
          });
        else
          emit({ type: 'preview', text: '正在逐步输出的需求分析。\n覆盖输入边界，等待完整校验。' });
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing fixture address');
    const envelope = (data: unknown) => ({
      code: 0,
      data,
      success: true,
      message: 'OK',
      requestId: 'mock-stream',
    });
    const conversation = () => ({
      id: cid,
      title: '需求分析',
      version: completed ? 3 : 1,
      nextSequence: completed ? 3 : 1,
      inFlightRequestId: null,
      updatedAt: '2026-10-30T00:00:00Z',
    });
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      const json = (data: unknown, status = 200) =>
        route.fulfill({
          status,
          contentType: 'application/json',
          body: JSON.stringify(envelope(data)),
        });
      if (path.endsWith('/messages/stream') || path.endsWith('/breakdown-requests/stream'))
        return route.continue({ url: `http://127.0.0.1:${address.port}/stream` });
      if (path.endsWith('/ai/availability'))
        return json({
          features: [
            { feature: 'requirement_analysis', available: true, reason: null },
            { feature: 'breakdown', available: true, reason: null },
          ],
        });
      if (path.endsWith('/resources'))
        return json({
          treeVersion: 0,
          prdVersion: 0,
          items: [],
          previewAvailable: false,
          canManage: false,
        });
      if (path.endsWith('/analysis-conversations'))
        return json(
          route.request().method() === 'POST'
            ? conversation()
            : { items: completed ? [conversation()] : [], nextCursor: null },
          route.request().method() === 'POST' ? 201 : 200,
        );
      if (path.endsWith('/messages'))
        return json({
          conversation: conversation(),
          items: completed
            ? [
                {
                  id: mid,
                  sequence: 2,
                  role: 'assistant',
                  contentMd: '已通过完整校验的正式回答。',
                  aiRequestId: rid,
                  status: 'completed',
                  sourceManifest: null,
                  contextHash: 'fixture',
                  createdAt: '2026-10-30T00:00:00Z',
                },
              ]
            : [],
          nextCursor: null,
        });
      if (path.endsWith('/cancel')) {
        stopped = true;
        emit({ type: 'error', status: 409, code: 1624, requestId: rid });
        active?.end();
        return json(
          breakdown
            ? {
                requestId: rid,
                status: 'invalid',
                errorCode: 'AI_CANCELLED',
                resultUnavailable: false,
              }
            : { requestId: rid, status: 'invalid', messageId: mid, errorCode: 'AI_CANCELLED' },
          breakdown ? 200 : 201,
        );
      }
      if (path.endsWith('/confirm-breakdown')) {
        createdTasks++;
        return json({ requestId: rid, createdTasks: [{ id: mid }] });
      }
      return route.fallback();
    });
    try {
      await page.goto('/login');
      await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
      await page.getByLabel('密码', { exact: true }).fill('correct-password');
      await page.getByRole('button', { name: '登录', exact: true }).click();
      await page.getByRole('button', { name: /星河研发团队/ }).click();
      await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
      await page.goto(`/organizations/${tenantA}/projects/${project}/requirements/${requirement}`);
      await page.getByRole('button', { name: 'AI 分析', exact: true }).click();
      await page.getByLabel('需求分析问题').fill('分析输入边界');
      await page.getByRole('button', { name: '发送', exact: true }).click();
      const preview = page.getByLabel('流式回答预览');
      await expect(preview).toContainText('正在逐步输出的需求分析');
      await expect(preview).toContainText('临时预览，尚未保存');
      await expect(page.getByText('已通过完整校验的正式回答。', { exact: true })).toHaveCount(0);
      await preview.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: test.info().outputPath(`stream-preview-${width}.png`),
        fullPage: true,
      });
      completed = true;
      emit({
        type: 'completed',
        result: { requestId: rid, status: 'success', messageId: mid, errorCode: null },
      });
      active?.end();
      await expect(page.getByText('已通过完整校验的正式回答。', { exact: true })).toBeVisible();
      await expect(preview).toHaveCount(0);
      await expect(page.getByLabel('需求分析问题')).toHaveValue('');
      await page.getByLabel('需求分析问题').fill('第二次分析保留问题');
      await page.getByRole('button', { name: '发送', exact: true }).click();
      await expect(preview).toBeVisible();
      await page.getByRole('button', { name: '停止', exact: true }).click();
      await expect(preview).toHaveCount(0);
      await expect(page.getByLabel('需求分析问题')).toHaveValue('第二次分析保留问题');
      await expect(page.getByRole('button', { name: '发送', exact: true })).toBeEnabled();
      expect(stopped).toBe(true);
      breakdown = true;
      await page.getByRole('link', { name: 'AI 拆解', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'AI 需求拆解', exact: true })).toBeVisible();
      await page.getByLabel('输入拆解对话消息').fill('请拆解登录输入边界');
      await page.getByRole('button', { name: '发送', exact: true }).click();
      const tasksPreview = page.getByLabel('流式回答预览');
      await expect(tasksPreview).toContainText('正在检查已有任务覆盖');
      await expect(page.getByLabel('草稿 1 标题')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /确认创建/ })).toHaveCount(0);
      expect(createdTasks).toBe(0);
      await page.screenshot({
        path: test.info().outputPath(`breakdown-preview-${width}.png`),
        fullPage: true,
      });
      emit({
        type: 'completed',
        result: {
          requestId: rid,
          sourceVersion: state.requirementVersion,
          status: 'success',
          answerMd: '已检查现有任务，登录输入边界尚未覆盖。',
          drafts: [
            {
              title: '实现登录输入校验',
              descriptionMd: '完整校验后的草稿',
              priority: 'P1',
              estimateHours: '2.00',
              sourceIds: ['brief'],
            },
          ],
          assessment: [
            {
              requirement: '登录输入边界',
              coverage: 'uncovered',
              taskIds: [],
              sourceIds: ['brief'],
              explanation: '需要补足校验',
            },
          ],
          questions: [],
          sources: [
            {
              sourceId: 'brief',
              name: '需求说明',
              category: 'brief',
              resourceId: null,
              contentRevision: state.requirementVersion,
            },
          ],
          contextHash: 'a'.repeat(64),
          staticPrototypeOnly: true,
        },
      });
      active?.end();
      await expect(page.getByText('已检查现有任务，登录输入边界尚未覆盖。')).toBeVisible();
      await expect(page.getByLabel('草稿 1 标题')).toHaveValue('实现登录输入校验');
      await expect(tasksPreview).toHaveCount(0);
      await page.getByLabel('草稿 1 标题').fill('编辑后的登录输入校验');
      await page.getByRole('link', { name: '返回需求详情', exact: true }).click();
      await expect(page.getByRole('dialog', { name: '放弃未保存的修改？' })).toBeVisible();
      await page.getByRole('button', { name: '继续编辑', exact: true }).click();
      await expect(page.getByLabel('草稿 1 标题')).toHaveValue('编辑后的登录输入校验');
      await page.getByRole('button', { name: '确认创建 1 个任务' }).click();
      await expect(page.getByText('已创建 1 个任务', { exact: true })).toBeVisible();
      expect(createdTasks).toBe(1);
      await page.getByLabel('输入拆解对话消息').fill('继续补充异常分支');
      await page.getByRole('button', { name: '发送', exact: true }).click();
      await expect(tasksPreview).toBeVisible();
      await page.getByRole('button', { name: '停止', exact: true }).click();
      await expect(tasksPreview).toHaveCount(0);
      await expect(page.getByRole('button', { name: /确认创建/ })).toHaveCount(0);
      expect(createdTasks).toBe(1);
      expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
        true,
      );
    } finally {
      active?.destroy();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
}
