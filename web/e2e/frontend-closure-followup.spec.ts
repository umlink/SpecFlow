import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { fixtureIterationId, fixtureTaskId, mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const apiBase = `/api/tenants/${tenantA}/projects/${projectId}`;
const base = `/organizations/${tenantA}/projects/${projectId}`;

for (const width of [1440, 1280, 1024]) {
  test(`confirmed project saves, close sequence and live moderation at ${width}px (Mock API)`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page, { authenticated: true, role: 'admin', iterationStatus: 'completed' });
    let name = '协作平台';
    let version = 0;
    let canManage = true;
    let paused = false;
    let managementReads = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const versions: number[] = [];
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const respond = (data: unknown) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            code: 0,
            data,
            success: true,
            message: 'OK',
            requestId: 'followup',
          }),
        });
      const project = () => ({
        id: projectId,
        key: 'FLOW',
        name,
        version,
        canManage,
        status: 'active',
        description: null,
        startDate: null,
        endDate: null,
        leader: { id: '00000000-0000-4000-8000-000000000077', displayName: '当前负责人' },
      });
      if (url.pathname === `${apiBase}/management` && request.method() === 'GET') {
        managementReads++;
        if (paused) {
          await gate;
          paused = false;
        }
        return respond(project());
      }
      if (url.pathname === apiBase && request.method() === 'GET') return respond(project());
      if (url.pathname === apiBase && request.method() === 'PATCH') {
        const body = z
          .object({ name: z.string(), version: z.number() })
          .parse(request.postDataJSON() as unknown);
        versions.push(body.version);
        name = body.name;
        version++;
        if (versions.length === 1) paused = true;
        return respond(project());
      }
      if (url.pathname.endsWith('/comments') && request.method() === 'GET')
        return respond({
          items: [
            {
              id: '00000000-0000-4000-8000-000000000088',
              projectId,
              documentType: 'task',
              documentId: fixtureTaskId,
              author: { id: '00000000-0000-4000-8000-000000000089', displayName: '其他成员' },
              bodyMd: '权限复核评论',
              mentions: [],
              attachments: { mountIds: [] },
              version: 0,
              createdAt: '2026-11-01T00:00:00Z',
              updatedAt: '2026-11-01T00:00:00Z',
            },
          ],
          total: 1,
          pageInfo: { nextCursor: null, hasMore: false },
        });
      return route.fallback();
    });

    await page.goto(`${base}/settings`);
    const input = page.getByLabel('项目名称', { exact: true });
    await input.fill('已保存名称');
    await page.getByRole('button', { name: '保存修改', exact: true }).click();
    await expect.poll(() => managementReads).toBeGreaterThan(1);
    await expect(input).toHaveValue('已保存名称');
    await page.screenshot({
      path: info.outputPath(`confirmed-save-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await input.fill('接着编辑的新草稿');
    release();
    await expect(page.getByRole('button', { name: '保存修改', exact: true })).toBeEnabled();
    await expect(input).toHaveValue('接着编辑的新草稿');
    await page.getByRole('button', { name: '保存修改', exact: true }).click();
    await expect.poll(() => versions).toEqual([0, 1]);

    await page.goto(`${base}/iterations/${fixtureIterationId}`);
    await expect(page.getByRole('button', { name: '第 1 次关闭', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '第 2 次关闭', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '第 1 次关闭', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: '关闭快照（第 1 次）', exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: info.outputPath(`first-close-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });

    canManage = false;
    await page.goto(`${base}/tasks/${fixtureTaskId}`);
    await expect(page.getByText('权限复核评论', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: '删除 其他成员 的评论', exact: true }),
    ).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
