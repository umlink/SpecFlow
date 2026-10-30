import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fixtureTaskId, mockApi, tenantA } from './support/api-fixture.js';
const id = '01900000-0000-7000-8000-000000000004';
const secret = 'afp_' + 'a'.repeat(43);
for (const width of [1440, 1280, 1024]) {
  test(`organization token lifecycle at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page);
    let exists = false,
      revoked = false;
    const item = () => ({
      id,
      tenantId: tenantA,
      name: '开发电脑',
      prefix: secret.slice(0, 12),
      createdAt: '2026-10-30T00:00:00Z',
      expiresAt: '2026-11-29T00:00:00Z',
      revokedAt: revoked ? '2026-10-30T01:00:00Z' : null,
      lastUsedAt: null,
    });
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
        expect(request.postDataJSON()).toEqual({ name: '开发电脑' });
        exists = true;
        return route.fulfill({ status: 201, json: envelope({ token: secret, item: item() }) });
      }
      if (request.method() === 'DELETE') {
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
    await page.goto('/login');
    await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
    await page.getByLabel('密码', { exact: true }).fill('correct-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: /星河研发团队/ }).click();
    await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
    const open = async () => {
      await page.getByRole('button', { name: '账号与组织', exact: true }).click();
      await page.getByRole('menuitem', { name: '编码助手接入', exact: true }).click();
      await expect(page.getByRole('dialog', { name: '编码助手接入' })).toBeVisible();
    };
    await open();
    await page.getByLabel('令牌名称', { exact: true }).fill('开发电脑');
    await page.getByRole('button', { name: '创建组织令牌', exact: true }).click();
    await expect(page.getByLabel('新令牌（仅此一次）', { exact: true })).toHaveValue(secret);
    await expect(page.getByLabel('仓库 .aiflow.json（不含密钥）', { exact: true })).not.toHaveValue(
      new RegExp(secret),
    );
    for (const client of ['Codex App', 'Codex CLI', 'Claude Code']) {
      await page.getByRole('tab', { name: client, exact: true }).click();
      const panel = page.getByRole('tabpanel', { name: client, exact: true });
      const isClaude = client === 'Claude Code';
      const configuration = panel.getByLabel(
        isClaude ? 'Claude Code 配置' : 'Codex App / CLI 配置',
        { exact: true },
      );
      await expect(configuration).toHaveValue(/http:\/\/127\.0\.0\.1:5173\/api\/mcp/);
      await expect(configuration).not.toHaveValue(new RegExp(secret));
      if (isClaude) {
        expect(JSON.parse(await configuration.inputValue())).toEqual({
          mcpServers: {
            aiflow: {
              type: 'http',
              url: 'http://127.0.0.1:5173/api/mcp',
              headers: { Authorization: 'Bearer ${AIFLOW_TOKEN}' },
            },
          },
        });
      }
      await expect(panel.getByLabel('在目标代码仓库安装统一 Skill（macOS / Linux）')).toHaveValue(
        isClaude ? /\.claude\/skills\/aiflow-development/ : /\.agents\/skills\/aiflow-development/,
      );
    }
    const pendingDownload = page.waitForEvent('download');
    await page
      .getByRole('tabpanel', { name: 'Claude Code', exact: true })
      .getByRole('link', { name: '下载统一 Skill' })
      .click();
    const download = await pendingDownload;
    expect(download.suggestedFilename()).toBe('SKILL.md');
    const downloaded = await download.path();
    expect(downloaded).not.toBeNull();
    if (!downloaded) throw new Error('Skill download did not finish');
    const skill = await readFile(downloaded, 'utf8');
    expect(skill).toBe(
      await readFile(
        new URL('../public/skills/aiflow-development/SKILL.md', import.meta.url),
        'utf8',
      ),
    );
    expect(skill).not.toContain(secret);
    await expect(page.getByRole('dialog')).toBeVisible();
    await page
      .getByRole('dialog')
      .screenshot({ path: test.info().outputPath(`setup-${width}.png`) });
    await page.screenshot({ path: test.info().outputPath(`token-${width}.png`), fullPage: true });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await open();
    await expect(page.getByText('开发电脑', { exact: true })).toBeVisible();
    await expect(page.getByLabel('新令牌（仅此一次）', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    await expect(page.getByText('已撤销', { exact: true })).toBeVisible();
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
  await expect(page.getByRole('heading', { name: '实现登录表单校验' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: '状态（执行态互转）' })).toContainText('待办');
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
