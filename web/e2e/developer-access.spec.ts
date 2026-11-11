import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { mockApi, tenantA } from './support/api-fixture.js';
const tokenId = '01900000-0000-7000-8000-000000000004';
const secret = 'afp_' + 'a'.repeat(43);
for (const width of [1440, 1280, 1024]) {
  test(`SpecFlow-only access and legacy guide suppression at ${width}px (Mock)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page, { authenticated: true });
    let exists = false,
      revoked = false;
    const envelope = (data: unknown) => ({
      code: 0,
      data,
      message: 'OK',
      success: true,
      requestId: 'specflow-access',
    });
    const item = () => ({
      id: tokenId,
      tenantId: tenantA,
      name: '开发电脑',
      prefix: secret.slice(0, 12),
      token: secret,
      createdAt: '2026-11-10T00:00:00Z',
      expiresAt: '2099-11-29T00:00:00Z',
      revokedAt: revoked ? '2026-11-10T01:00:00Z' : null,
      lastUsedAt: null,
      allowTestExecution: false,
    });
    await page.route('**/api/tenants/*/developer-tokens**', async (route) => {
      if (route.request().method() === 'POST') {
        exists = true;
        return route.fulfill({ json: envelope({ token: secret, item: item() }) });
      }
      if (route.request().method() === 'DELETE') {
        revoked = true;
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({
        json: envelope({
          enabled: true,
          items: exists ? [item()] : [],
          total: exists ? 1 : 0,
          offset: 0,
          limit: 20,
        }),
      });
    });
    const guide = {
      id: '019a4320-0000-7000-8000-000000000001',
      type: 'codex-app',
      name: 'Codex App',
      enabled: true,
      sortOrder: 0,
      updatedAt: '2026-11-10T00:00:00Z',
      markdown: await readFile(
        new URL(
          '../../server/prisma/migrations/20261110100000_specflow_only_client_guides/guides/codex-app.md',
          import.meta.url,
        ),
        'utf8',
      ),
    };
    const legacy = {
      ...guide,
      id: '019a4320-0000-7000-8000-000000000009',
      name: '旧自定义客户端',
      type: 'legacy-custom',
      markdown: '# 旧配置\nclaude mcp add-json --scope user aiflow {{mcpUrl}} {{token}}',
    };
    await page.route('**/api/tenants/*/developer-client-guides**', async (route) => {
      const id = new URL(route.request().url()).pathname.split('/')[5];
      return route.fulfill({
        json: envelope(
          id
            ? id === guide.id
              ? guide
              : legacy
            : { items: [guide, legacy], total: 2, offset: 0, limit: 20 },
        ),
      });
    });
    await page.goto(`/organizations/${tenantA}/developer-access`);
    await expect(page.getByText('MCP 服务已禁用', { exact: true })).toBeVisible();
    await expect(page.getByLabel('SpecFlow 接入信息')).toContainText(
      'specflow-init / specflow-login',
    );
    await expect(page.getByRole('link', { name: '查看 SKILL.md', exact: true })).toHaveAttribute(
      'href',
      /\/skills\/specflow\/SKILL.md$/,
    );
    await expect(
      page.getByRole('link', { name: '下载完整 SpecFlow 文档包', exact: true }),
    ).toHaveAttribute('href', /\/skills\/specflow.zip$/);
    await page.getByLabel('令牌名称').fill('开发电脑');
    await page.getByRole('button', { name: '创建组织令牌', exact: true }).click();
    await expect(page.getByText(secret, { exact: true })).toBeVisible();
    await expect(page.getByLabel('SpecFlow 接入信息')).not.toContainText(secret);
    await page.getByLabel('编码助手客户端', { exact: true }).selectOption(legacy.id);
    await expect(page.getByText('此旧接入教程已停用', { exact: true })).toBeVisible();
    await expect(page.getByText('claude mcp add-json', { exact: false })).toHaveCount(0);
    await page.getByLabel('编码助手客户端', { exact: true }).selectOption(guide.id);
    const article = page.getByRole('article', { name: 'Codex App接入教程', exact: true });
    await expect(article).toContainText('此旧接入教程已停用');
    await expect(article).not.toContainText(secret);
    for (const file of ['SKILL.md', 'references/protocol.md', 'references/api/complete-task.md']) {
      const response = await page.request.get('/skills/specflow/' + file);
      expect(response.ok()).toBe(true);
      expect(await response.text()).toBe(
        await readFile(new URL('../public/skills/specflow/' + file, import.meta.url), 'utf8'),
      );
    }
    await page
      .getByRole('heading', { name: 'SpecFlow Skill 接入教程', exact: true })
      .scrollIntoViewIfNeeded();
    expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`specflow-only-${width}.png`),
      fullPage: true,
    });
    await page.reload();
    await expect(page.getByText('开发电脑', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    await expect(page.getByText('已撤销', { exact: true })).toBeVisible();
  });
}
