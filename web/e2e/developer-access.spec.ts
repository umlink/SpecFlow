import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';
const tokenId = '01900000-0000-7000-8000-000000000004';
const secret = 'afp_' + 'a'.repeat(43);
for (const width of [1440, 1280, 1024, 390]) {
  test(`single-token SpecFlow setup, confirmed deletion and replacement at ${width}px (Mock)`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page, { authenticated: true });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: (text: string) => {
            Reflect.set(globalThis, '__copiedSpecflowConfig', text);
            return Promise.resolve();
          },
        },
      });
    });
    let exists = false,
      deleted = 0,
      guideRequests = 0;
    const envelope = (data: unknown) => ({
      code: 0,
      success: true,
      message: 'OK',
      requestId: 'token-ui',
      data,
    });
    await page.route('**/api/tenants/*/developer-tokens**', async (route) => {
      const method = route.request().method();
      if (method === 'DELETE') {
        exists = false;
        deleted++;
        return route.fulfill({ status: 204 });
      }
      const item = {
        id: tokenId,
        tenantId: tenantA,
        name: '开发电脑',
        prefix: secret.slice(0, 12),
        token: secret,
        createdAt: '2026-11-01T00:00:00Z',
        expiresAt: '2099-12-01T00:00:00Z',
        revokedAt: null,
        lastUsedAt: null,
        allowTestExecution: false,
      };
      if (method === 'POST') {
        expect(route.request().postDataJSON()).toEqual({
          name: '开发电脑',
          allowTestExecution: false,
        });
        expect(exists).toBe(false);
        exists = true;
        return route.fulfill({ json: envelope({ token: secret, item }) });
      }
      return route.fulfill({
        json: envelope({
          enabled: true,
          items: exists ? [item] : [],
          total: exists ? 1 : 0,
          offset: 0,
          limit: 20,
        }),
      });
    });
    await page.route('**/api/tenants/*/developer-client-guides**', async (route) => {
      guideRequests++;
      return route.fulfill({ json: envelope({ items: [], total: 0, offset: 0, limit: 20 }) });
    });
    await page.goto(`/organizations/${tenantA}/developer-access`);
    await expect(page.locator('[data-slot="card"]').first()).toHaveCSS(
      'border-bottom-width',
      '0px',
    );
    await expect(
      page.getByRole('link', { name: '下载完整 SpecFlow 文档包', exact: true }),
    ).toHaveAttribute('href', /\/skills\/specflow.zip$/);
    await expect(page.getByText('MCP 服务已禁用', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('编码助手客户端', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await page.getByLabel('令牌名称').fill('开发电脑');
    await page.getByRole('button', { name: '创建组织令牌', exact: true }).click();
    const config = page.getByRole('textbox', {
      name: 'SpecFlow 配置 JSON（开发电脑）',
      exact: true,
    });
    const expectedConfig = JSON.stringify(
      { origin: 'http://127.0.0.1:5173', token: secret },
      null,
      2,
    );
    await expect(config).toHaveValue(expectedConfig);
    await expect(config).toHaveAttribute('readonly');
    await page.getByRole('button', { name: '复制配置', exact: true }).click();
    expect(
      await page.evaluate((): unknown => Reflect.get(globalThis, '__copiedSpecflowConfig')),
    ).toBe(expectedConfig);
    await expect(page.getByRole('button', { name: '创建组织令牌', exact: true })).toHaveCount(0);
    await expect(page.getByRole('document', { name: '正文预览' })).not.toContainText(secret);
    expect(guideRequests).toBe(0);
    expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`single-token-${width}.png`),
      fullPage: true,
    });
    await page.reload();
    await expect(config).toHaveValue(expectedConfig);
    await page.getByRole('button', { name: '删除', exact: true }).click();
    await page.getByRole('button', { name: '取消', exact: true }).click();
    expect(deleted).toBe(0);
    await page.getByRole('button', { name: '删除', exact: true }).click();
    await page.getByRole('button', { name: '确认删除', exact: true }).click();
    await expect(page.getByLabel('令牌名称')).toBeVisible();
    expect(deleted).toBe(1);
    await expect(config).toHaveCount(0);
    await page.getByLabel('令牌名称').fill('开发电脑');
    await page.getByRole('button', { name: '创建组织令牌', exact: true }).click();
    await expect(config).toHaveValue(expectedConfig);
  });
}
