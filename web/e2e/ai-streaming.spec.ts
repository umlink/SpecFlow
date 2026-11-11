import { createServer } from 'node:http';
import type { ServerResponse } from 'node:http';
import { z } from 'zod';
import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';
const project = '00000000-0000-4000-8000-000000000010',
  requirement = '00000000-0000-4000-8000-000000000012';
const cid = '01900000-0000-7000-8000-000000000031',
  draftId = '01900000-0000-7000-8000-000000000032',
  mid = '01900000-0000-7000-8000-000000000033';
for (const width of [1440, 1280, 1024])
  test(`durable assistant chunked preview, stop and confirmation at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page);
    let active: ServerResponse | undefined;
    let intent: 'discussion' | 'breakdown' = 'discussion',
      rid = crypto.randomUUID(),
      stopped = false,
      createdTasks = 0;
    let rows: Array<Record<string, unknown>> = [];
    const conversation = {
      id: cid,
      title: 'AI 助手',
      version: 1,
      nextSequence: 1,
      draftVersion: 0,
      inFlightRequestId: null as string | null,
      updatedAt: '2026-11-11T00:00:00Z',
    };
    const candidate = {
      draftId,
      title: '实现登录输入校验',
      descriptionMd: '完整校验后的草稿',
      priority: 'P1',
      estimateHours: null,
      assigneeId: null,
      sourceIds: ['brief'],
    };
    let drafts: unknown = null;
    const emit = (value: unknown) => active?.write(`data: ${JSON.stringify(value)}\n\n`);
    const result = () => ({
      requestId: rid,
      status: 'success',
      messageId: mid,
      errorCode: null,
      intent,
      conversationVersion: conversation.version,
      draftVersion: conversation.draftVersion,
    });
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
      let body = '';
      request.setEncoding('utf8');
      request.on('data', (chunk: string) => {
        body += chunk;
      });
      request.on('end', () => {
        intent = z
          .object({ intent: z.enum(['discussion', 'breakdown']) })
          .parse(JSON.parse(body)).intent;
        rid = crypto.randomUUID();
        active = response;
        conversation.inFlightRequestId = rid;
        conversation.version++;
        conversation.nextSequence += 2;
        rows.push({
          id: rid,
          sequence: rows.length + 1,
          role: 'assistant',
          intent,
          status: 'pending',
          contentMd: '',
          payload: null,
          aiRequestId: rid,
          contextHash: 'fixture',
          sourceManifest: null,
          createdAt: conversation.updatedAt,
        });
        response.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-store',
        });
        emit({ type: 'started', requestId: rid });
        emit({
          type: 'preview',
          text: intent === 'discussion' ? '正在逐步输出的需求分析。' : '正在检查已有任务覆盖。',
        });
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
      requestId: 'streaming-contract',
    });
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      const json = (data: unknown) => route.fulfill({ json: envelope(data) });
      if (path.endsWith('/messages/stream'))
        return route.continue({ url: `http://127.0.0.1:${address.port}/stream` });
      if (path.endsWith('/ai/availability'))
        return json({
          features: ['breakdown', 'requirement_analysis'].map((feature) => ({
            feature,
            available: true,
            reason: null,
          })),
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
            ? conversation
            : { items: [conversation], nextCursor: null },
        );
      if (path.endsWith('/messages')) return json({ conversation, items: rows, nextCursor: null });
      if (path.endsWith('/draft-set'))
        return json({
          draftVersion: conversation.draftVersion,
          draftSet: drafts,
          sourceState: 'current',
          changedReasons: [],
        });
      if (path.endsWith('/draft-set/confirm')) {
        createdTasks++;
        const confirmation = {
          confirmedAt: conversation.updatedAt,
          createdTasks: [{ draftId, id: mid, code: 'FLOW-T-9' }],
        };
        drafts = {
          schemaVersion: 1,
          sourceRequestId: rid,
          sourceMessageId: mid,
          sourceVersion: 0,
          sourceSnapshot: { contextHash: 'a'.repeat(64), selectedPrds: [] },
          state: 'confirmed',
          drafts: [candidate],
          selectedDraftIds: [draftId],
          confirmation,
        };
        conversation.draftVersion++;
        return json({ draftVersion: conversation.draftVersion, confirmation });
      }
      if (path.endsWith('/cancel')) {
        stopped = true;
        conversation.inFlightRequestId = null;
        conversation.version++;
        rows = rows.map((row) => (row.aiRequestId === rid ? { ...row, status: 'cancelled' } : row));
        emit({ type: 'error', status: 409, code: 1624, requestId: rid });
        active?.end();
        return json({ ...result(), status: 'invalid', errorCode: 'AI_CANCELLED' });
      }
      return route.fallback();
    });
    const complete = () => {
      conversation.inFlightRequestId = null;
      conversation.version++;
      if (intent === 'breakdown') {
        conversation.draftVersion++;
        drafts = {
          schemaVersion: 1,
          sourceRequestId: rid,
          sourceMessageId: mid,
          sourceVersion: 0,
          sourceSnapshot: { contextHash: 'a'.repeat(64), selectedPrds: [] },
          state: 'pending',
          drafts: [candidate],
          selectedDraftIds: [draftId],
          confirmation: null,
        };
      }
      rows = rows.map((row) =>
        row.aiRequestId === rid
          ? {
              ...row,
              status: 'completed',
              contentMd:
                intent === 'discussion'
                  ? '已通过完整校验的正式回答。'
                  : '已检查现有任务，登录输入边界尚未覆盖。',
            }
          : row,
      );
      emit({ type: 'completed', result: result() });
      active?.end();
    };
    try {
      await page.goto('/login');
      await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
      await page.getByLabel('密码', { exact: true }).fill('correct-password');
      await page.getByRole('button', { name: '登录', exact: true }).click();
      await page.getByRole('button', { name: /星河研发团队/ }).click();
      await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
      await page.goto(
        `/organizations/${tenantA}/projects/${project}/requirements/${requirement}/breakdown`,
      );
      await expect(page.getByRole('heading', { name: 'AI 助手', exact: true })).toBeVisible();
      await page.getByLabel('需求讨论问题', { exact: true }).fill('分析输入边界');
      await page.getByRole('button', { name: '发送', exact: true }).click();
      const preview = page.getByLabel('流式回答预览');
      await expect(preview).toContainText('正在逐步输出的需求分析');
      await expect(page.getByText('已通过完整校验的正式回答。', { exact: true })).toHaveCount(0);
      complete();
      await expect(page.getByText('已通过完整校验的正式回答。', { exact: true })).toBeVisible();
      await expect(preview).toHaveCount(0);
      await page.getByRole('button', { name: '生成任务草稿', exact: true }).click();
      await expect(preview).toContainText('正在检查已有任务覆盖');
      await page.getByRole('button', { name: '停止生成', exact: true }).click();
      await expect(preview).toHaveCount(0);
      expect(stopped).toBe(true);
      expect(createdTasks).toBe(0);
      await expect(page.getByRole('button', { name: '生成任务草稿', exact: true })).toBeEnabled();
      await page.getByRole('button', { name: '生成任务草稿', exact: true }).click();
      await expect(preview).toBeVisible();
      complete();
      await expect(
        page.getByText('已检查现有任务，登录输入边界尚未覆盖。', { exact: true }),
      ).toBeVisible();
      if (width < 1280) await page.getByRole('button', { name: '资料与草稿', exact: true }).click();
      await page.getByLabel('标题', { exact: true }).fill('编辑后的登录输入校验');
      if (width < 1280) await page.keyboard.press('Escape');
      await page.getByRole('link', { name: '返回需求', exact: true }).click();
      await expect(page.getByRole('dialog', { name: '放弃未保存的修改？' })).toBeVisible();
      await page.getByRole('button', { name: '继续编辑', exact: true }).click();
      await expect(page.getByRole('dialog', { name: '放弃未保存的修改？' })).toBeHidden();
      if (width < 1280) await page.getByRole('button', { name: '资料与草稿', exact: true }).click();
      await expect(page.getByLabel('标题', { exact: true })).toHaveValue('编辑后的登录输入校验');
      await page.screenshot({
        path: test.info().outputPath(`assistant-stream-${width}.png`),
        fullPage: true,
      });
      await page.getByRole('button', { name: '确认创建', exact: true }).click();
      await page.getByRole('button', { name: '确认创建任务', exact: true }).click();
      await expect(page.getByRole('link', { name: 'FLOW-T-9', exact: true })).toBeVisible();
      expect(createdTasks).toBe(1);
      expect(
        await page.evaluate<boolean>('document.documentElement.scrollWidth <= innerWidth'),
      ).toBe(true);
    } finally {
      active?.destroy();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
