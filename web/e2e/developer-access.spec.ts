import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fixtureTaskId, mockApi, tenantA } from './support/api-fixture.js';
const id = '01900000-0000-7000-8000-000000000004';
const secret = 'afp_' + 'a'.repeat(43);
const expiredSecret = 'afp_' + 'e'.repeat(43);
for (const width of [1440, 1280, 1024]) {
  test(`organization token lifecycle at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page);
    const guides = await Promise.all(
      ['codex-app', 'codex-cli', 'claude-code', 'deepseek-harness'].map(async (type, index) => ({
        id: `019a4320-0000-7000-8000-00000000000${index + 1}`,
        type,
        name: ['Codex App', 'Codex CLI', 'Claude Code', 'DeepSeek Harness'][index],
        enabled: true,
        sortOrder: index,
        updatedAt: '2026-11-02T00:00:00Z',
        markdown:
          index < 3
            ? await readFile(
                new URL(
                  `../../server/prisma/migrations/20261102000100_developer_client_guides/guides/${type}.md`,
                  import.meta.url,
                ),
                'utf8',
              )
            : '# 自定义客户端接入\n\n```sh\necho {{mcpUrl}}\n```\n\n组织：{{tenantId}}\n\n令牌：{{token}}',
      })),
    );
    await page.route('**/api/tenants/*/developer-client-guides**', async (route) => {
      const guideId = new URL(route.request().url()).pathname.split('/')[5];
      const data = guideId
        ? guides.find((guide) => guide.id === guideId)
        : {
            items: guides.map((guide) => ({
              id: guide.id,
              type: guide.type,
              name: guide.name,
              enabled: guide.enabled,
              sortOrder: guide.sortOrder,
              updatedAt: guide.updatedAt,
            })),
            total: guides.length,
            offset: 0,
            limit: 20,
          };
      return route.fulfill({
        json: { code: 0, data, message: 'OK', success: true, requestId: 'guides-e2e' },
      });
    });
    await page.addInitScript(
      `Object.defineProperty(navigator, 'clipboard', {value: {writeText: async (text) => {window.copiedCode = text;}}});`,
    );
    let exists = false,
      revoked = false;
    const item = () => ({
      id,
      tenantId: tenantA,
      name: '开发电脑',
      prefix: secret.slice(0, 12),
      token: secret,
      createdAt: '2026-10-30T00:00:00Z',
      expiresAt: '2099-11-29T00:00:00Z',
      revokedAt: revoked ? '2026-10-30T01:00:00Z' : null,
      lastUsedAt: null,
      allowTestExecution: true,
    });
    const expiredItem = {
      ...item(),
      id: '01900000-0000-7000-8000-000000000005',
      name: '已到期电脑',
      token: expiredSecret,
      expiresAt: '2000-01-01T00:00:00Z',
      revokedAt: null,
    };
    const envelope = (data: unknown) => ({
      code: 0,
      data,
      message: 'OK',
      success: true,
      requestId: 'developer-access-e2e',
    });
    await page.route('**/api/tenants/*/developer-tokens**', async (route) => {
      const request = route.request();
      if (request.method() === 'POST') {
        expect(request.postDataJSON()).toEqual({ name: '开发电脑', allowTestExecution: true });
        exists = true;
        return route.fulfill({ status: 200, json: envelope({ token: secret, item: item() }) });
      }
      if (request.method() === 'DELETE') {
        revoked = true;
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({
        json: envelope({
          enabled: true,
          items: exists ? [expiredItem, item()] : [expiredItem],
          total: exists ? 2 : 1,
          offset: 0,
          limit: 20,
        }),
      });
    });
    await page.goto('/login');
    await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
    await page.getByLabel('密码', { exact: true }).fill('correct-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: /星河研发团队/ }).click();
    await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
    const open = async () => {
      await page.getByRole('button', { name: '账号与组织', exact: true }).click();
      await page.getByRole('menuitem', { name: '编码助手接入', exact: true }).click();
      await expect(page).toHaveURL(`/organizations/${tenantA}/developer-access`);
      await expect(page.getByRole('heading', { name: '编码助手接入', exact: true })).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };
    await open();
    await expect(page.getByText('已到期', { exact: true })).toBeVisible();
    const codexConfig = page.getByLabel('Codex（用户级，~/.codex/config.toml）', { exact: true });
    await expect(codexConfig).toHaveValue(/afp_你的令牌/);
    await expect(codexConfig).not.toHaveValue(new RegExp(expiredSecret));
    await page.getByLabel('令牌名称', { exact: true }).fill('开发电脑');
    await page.getByRole('checkbox', { name: '允许 AI 测试批次回写', exact: true }).check();
    await page.getByRole('button', { name: '创建组织令牌', exact: true }).click();
    await expect(codexConfig).toHaveValue(new RegExp(secret));
    await expect(
      page.getByRole('checkbox', { name: '允许 AI 测试批次回写', exact: true }),
    ).not.toBeChecked();
    for (const guide of guides) {
      await page.getByLabel('编码助手客户端', { exact: true }).selectOption(guide.id);
      const article = page.getByRole('article', { name: guide.name + '接入教程', exact: true });
      await expect(article).toContainText(new URL('/api/mcp', page.url()).href);
      if (guide.type === 'deepseek-harness') await expect(article).toContainText(secret);
      await expect(
        article.getByRole('button', { name: '复制代码', exact: true }).first(),
      ).toBeVisible();
    }
    const custom = page.getByRole('article', { name: 'DeepSeek Harness接入教程', exact: true });
    await custom.getByRole('button', { name: '复制代码', exact: true }).click();
    expect(await page.evaluate('window.copiedCode')).toBe(
      'echo ' + new URL('/api/mcp', page.url()).href + '\n',
    );
    await expect(custom).toContainText(tenantA);
    const skillResponse = await page.request.get('/skills/aiflow-development/SKILL.md');
    expect(skillResponse.ok()).toBe(true);
    expect(await skillResponse.text()).toBe(
      await readFile(
        new URL('../public/skills/aiflow-development/SKILL.md', import.meta.url),
        'utf8',
      ),
    );
    const firstGuide = guides[0];
    if (!firstGuide) throw new Error('Missing initial tutorial');
    await page.getByLabel('编码助手客户端', { exact: true }).selectOption(firstGuide.id);
    await expect(
      page.getByRole('article', { name: 'Codex App接入教程', exact: true }),
    ).toBeVisible();
    await page
      .getByRole('article', { name: 'Codex App接入教程', exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath(`setup-${width}.png`) });
    await page.getByRole('heading', { name: '编码助手接入', exact: true }).scrollIntoViewIfNeeded();
    expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`token-${width}.png`), fullPage: true });
    await page.getByRole('link', { name: 'AIFlow 工作台', exact: true }).click();
    await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { name: '编码助手接入', exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText('开发电脑', { exact: true })).toBeVisible();
    await expect(codexConfig).toHaveValue(new RegExp(secret));
    await page
      .getByText('开发电脑', { exact: true })
      .locator('..')
      .locator('..')
      .getByRole('button', { name: '撤销', exact: true })
      .click();
    await expect(page.getByText('已撤销', { exact: true })).toBeVisible();
    await expect(codexConfig).toHaveValue(/afp_你的令牌/);
    await expect(codexConfig).not.toHaveValue(new RegExp(secret));
  });
}

test('task detail revalidates an external state change on visibility regain and page reload (Mock)', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.getByRole('button', { name: /星河研发团队/ }).click();
  await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
  await page.goto(
    `/organizations/${tenantA}/projects/00000000-0000-4000-8000-000000000010/tasks/${fixtureTaskId}`,
  );
  await expect(page.getByRole('button', { name: '实现登录表单校验', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '状态（执行态互转）' })).toContainText('待办');
  state.taskStatus = 'done';
  const refreshed = page.waitForResponse(
    (response) =>
      response.url().endsWith('/tasks/' + fixtureTaskId) && response.request().method() === 'GET',
  );
  // This fixed script runs in the browser; the E2E Node TypeScript project has no DOM globals.
  await page.evaluate('window.dispatchEvent(new Event("visibilitychange"))');
  await refreshed;
  await expect(page.getByText('已完成', { exact: true }).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText('已完成', { exact: true }).first()).toBeVisible();
});
