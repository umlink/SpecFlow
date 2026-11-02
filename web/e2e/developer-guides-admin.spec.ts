import { expect, test } from '@playwright/test';
import { mockApi } from './support/api-fixture.js';

for (const width of [1440, 1280, 1024]) {
  test(`platform maintains an arbitrary Markdown client at ${width}px (Mock)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page);
    let authenticated = false;
    const user = {
      id: '00000000-0000-4000-8000-000000000003',
      email: 'admin@example.test',
      username: 'admin',
      displayName: '平台管理员',
      platformRole: 'platform_admin',
    };
    const envelope = (data: unknown) => ({
      code: 0,
      data,
      message: 'OK',
      success: true,
      requestId: 'admin-guide-test',
    });
    await page.route('**/api/auth/*', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/auth/login') authenticated = true;
      if (authenticated && ['/api/auth/login', '/api/auth/refresh'].includes(path))
        return route.fulfill({
          json: envelope({ accessToken: 'admin-ui-test', expiresIn: 900, user, tenants: [] }),
        });
      return route.fallback();
    });
    await page.route('**/api/me', (route) => route.fulfill({ json: envelope(user) }));
    type Guide = {
      id: string;
      type: string;
      name: string;
      markdown: string;
      enabled: boolean;
      sortOrder: number;
      updatedAt: string;
    };
    let saved: Guide | null = null;
    let writes = 0;
    let rejectFirstUpdate = true;
    await page.route('**/api/platform/developer-client-guides**', async (route) => {
      const request = route.request();
      if (['POST', 'PATCH'].includes(request.method())) {
        if (request.method() === 'PATCH' && rejectFirstUpdate) {
          rejectFirstUpdate = false;
          return route.fulfill({
            status: 503,
            json: {
              code: 1016,
              data: null,
              message: '教程保存暂时失败',
              success: false,
              requestId: 'guide-save-failure',
            },
          });
        }
        const body: unknown = request.postDataJSON();
        expect(body).not.toHaveProperty('version');
        expect(body).toMatchObject({
          type: 'deepseek-harness',
          name: 'DeepSeek Harness',
          sortOrder: 7,
        });
        writes++;
        saved = {
          id: '019a4320-0000-7000-8000-000000000099',
          type: 'deepseek-harness',
          name: 'DeepSeek Harness',
          markdown: '',
          enabled: true,
          sortOrder: 7,
          ...(typeof body === 'object' && body !== null ? body : {}),
          updatedAt: `2026-11-02T0${writes}:00:00Z`,
        };
        return route.fulfill({ json: envelope(saved) });
      }
      const detail = new URL(request.url()).pathname.endsWith('/' + saved?.id);
      const summary = saved
        ? {
            id: saved.id,
            type: saved.type,
            name: saved.name,
            enabled: saved.enabled,
            sortOrder: saved.sortOrder,
            updatedAt: saved.updatedAt,
          }
        : null;
      return route.fulfill({
        json: envelope(
          detail
            ? saved
            : { items: summary ? [summary] : [], total: summary ? 1 : 0, offset: 0, limit: 20 },
        ),
      });
    });
    await page.goto('/login');
    await page.getByLabel('邮箱或用户名', { exact: true }).fill('admin');
    await page.getByLabel('密码', { exact: true }).fill('correct-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.goto('/platform?tab=developer-guides');
    await page.getByRole('button', { name: '新增教程', exact: true }).click();
    await page.getByLabel('类型标识', { exact: true }).fill('deepseek-harness');
    await page.getByLabel('显示名称', { exact: true }).fill('DeepSeek Harness');
    await page.getByLabel('排序（越小越靠前）', { exact: true }).fill('7');
    const markdown =
      '# 快速接入\n\n```sh\necho {{mcpUrl}}\n```\n\n组织：{{tenantId}}\n\n令牌：`${AIFLOW_TOKEN}`';
    await page.getByLabel('接入教程 Markdown 正文', { exact: true }).fill(markdown);
    const preview = page.getByRole('region', { name: '接入教程展示预览', exact: true });
    await expect(preview).toContainText(new URL('/api/mcp', page.url()).href);
    await expect(preview.getByRole('button', { name: '复制代码', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '保存教程', exact: true }).click();
    await expect(page.getByText('更新时间：', { exact: false })).toBeVisible();
    await expect(page.getByLabel('接入教程 Markdown 正文', { exact: true })).toHaveValue(markdown);
    await page.getByRole('checkbox', { name: '启用教程', exact: true }).uncheck();
    await page.getByRole('button', { name: '保存教程', exact: true }).click();
    await expect(page.getByText('教程保存暂时失败', { exact: true })).toBeVisible();
    await expect(page.getByLabel('接入教程 Markdown 正文', { exact: true })).toHaveValue(markdown);
    await page.getByRole('button', { name: '保存教程', exact: true }).click();
    await expect.poll(() => writes).toBe(2);
    await expect(page.getByRole('button', { name: '保存教程', exact: true })).toBeDisabled();
    expect(writes).toBe(2);
    expect(saved).toMatchObject({ enabled: false, markdown });
    expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`guide-editor-${width}.png`),
      fullPage: true,
    });
    await page.getByRole('button', { name: '返回教程列表', exact: true }).click();
    await expect(page.getByText('停用', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '编辑 DeepSeek Harness', exact: true }).click();
    await expect(page.getByRole('checkbox', { name: '启用教程', exact: true })).not.toBeChecked();
  });
}
