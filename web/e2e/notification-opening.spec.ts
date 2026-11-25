import { expect, test } from '@playwright/test';
import { fixtureTaskId, mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const notificationId = '00000000-0000-4000-8000-000000000021';
const notificationsPath = `/organizations/${tenantA}/notifications`;
const apiPath = `/api/tenants/${tenantA}/notifications`;

function gate() {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

for (const width of [1440, 1280, 1024]) {
  test(`notification opening under slow requests at ${width}px (Mock API)`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page, { authenticated: true });
    let readGate = gate();
    const refreshGate = gate();
    let failRead = true;
    let readConfirmed = false;
    let readCalls = 0;
    let refreshCalls = 0;
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const respond = (data: unknown) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ code: 0, data, success: true, message: 'OK', requestId: 'slow' }),
        });
      if (path === `${apiPath}/${notificationId}/read` && request.method() === 'POST') {
        readCalls++;
        await readGate.promise;
        if (failRead)
          return route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 1016,
              data: null,
              success: false,
              message: 'Temporarily unavailable',
              requestId: 'slow',
            }),
          });
        readConfirmed = true;
        return route.fulfill({ status: 204 });
      }
      if (path === apiPath || path === `${apiPath}/unread-count`) {
        if (readConfirmed) {
          refreshCalls++;
          await refreshGate.promise;
        }
        if (path.endsWith('/unread-count')) return respond({ count: readConfirmed ? 0 : 1 });
        return respond({
          items: [
            {
              id: notificationId,
              type: 'mention',
              available: true,
              title: '确认登录输入边界',
              body: '林沐在评论中提到了你',
              target: { projectId, documentType: 'task', documentId: fixtureTaskId },
              readAt: readConfirmed ? '2026-10-31T00:01:00Z' : null,
              createdAt: '2026-10-31T00:00:00Z',
            },
          ],
          total: 1,
          pageInfo: { nextCursor: null, hasMore: false },
        });
      }
      return route.fallback();
    });
    try {
      await page.goto(`/organizations/${tenantA}/workbench`);
      const account = page.getByRole('button', { name: '账号与组织', exact: true });
      const notification = page.getByRole('link', { name: '通知', exact: true });
      await expect(notification).toBeVisible();
      await expect(notification).toHaveAttribute('aria-description', '1 条未读通知');
      await account.click();
      await expect(page.getByRole('menuitem', { name: '通知', exact: true })).toHaveCount(0);
      await page.keyboard.press('Escape');
      if (width === 1024) {
        await page.getByRole('button', { name: '展开侧边栏', exact: true }).click();
      }
      await expect(page.getByRole('link', { name: '工作台', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: '工时看板', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: '项目列表', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: /全局搜索/ })).toBeVisible();
      if (width === 1024) {
        await page.getByRole('button', { name: '收起侧边栏', exact: true }).click();
        await expect(notification).toHaveAttribute('aria-description', '1 条未读通知');
      }
      await notification.click();
      await expect(page).toHaveURL(notificationsPath);
      await expect(page.getByRole('menu')).toHaveCount(0);
      const link = page.getByRole('link', { name: /确认登录输入边界/ });
      await link.click();
      await expect(link.getByText('正在打开…', { exact: true })).toBeVisible();
      await expect(link).toHaveAttribute('aria-busy', 'true');
      await link.click();
      await expect.poll(() => readCalls).toBe(1);
      await expect(page).toHaveURL(notificationsPath);
      await page.screenshot({
        path: info.outputPath(`notification-opening-${width}.png`),
        fullPage: true,
        animations: 'disabled',
      });
      readGate.release();
      await expect(page.getByText('标记已读未完成', { exact: true })).toBeVisible();
      await expect(page).toHaveURL(notificationsPath);
      await expect(link).toHaveAttribute('aria-busy', 'false');
      await expect(link.getByText('正在打开…', { exact: true })).toHaveCount(0);

      readGate = gate();
      failRead = false;
      await link.click();
      await expect(link.getByText('正在打开…', { exact: true })).toBeVisible();
      readGate.release();
      await expect(page).toHaveURL(
        `${notificationsPath}?taskId=${fixtureTaskId}&taskProjectId=${projectId}`,
      );
      await expect.poll(() => refreshCalls).toBeGreaterThan(0);
      refreshGate.release();
      await expect(notification).not.toHaveAttribute('aria-description', '1 条未读通知');
      expect(readCalls).toBe(2);
      expect(errors).toEqual([]);
    } finally {
      readGate.release();
      refreshGate.release();
      await page.unrouteAll({ behavior: 'wait' });
    }
  });
}
