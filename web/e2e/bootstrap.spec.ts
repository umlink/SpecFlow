import { expect, test } from '@playwright/test';
import { mockApi, tenantA, tenantB } from './support/api-fixture.js';

async function login(page: import('@playwright/test').Page) {
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '选择你的工作空间' })).toBeVisible();
  await page.getByRole('button', { name: /星河研发团队/ }).click();
  await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
  await page.getByRole('tab', { name: /今天/ }).click();
}
test('login validates fields, preserves invalid credentials, reveals password and explains recovery', async ({
  page,
}) => {
  const api = await mockApi(page);
  await page.goto('/login');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByText('请输入邮箱或用户名', { exact: true })).toBeVisible();
  expect(api.loginCalls).toBe(0);
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('wrong-password');
  await page.getByRole('button', { name: '显示密码' }).click();
  await expect(page.getByLabel('密码', { exact: true })).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByText('账号或密码不正确，请检查后重试。')).toBeVisible();
  await expect(page.getByLabel('密码', { exact: true })).toHaveValue('wrong-password');
  await page.getByRole('button', { name: '忘记密码？' }).click();
  await expect(page.getByRole('dialog')).toContainText('平台管理员');
  await page.keyboard.press('Escape');
  expect(api.loginCalls).toBe(1);
});
test('workbench uses real-shaped counts, paginates, reads details, reloads and changes organization scope', async ({
  page,
}) => {
  await mockApi(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  await expect(page.getByRole('tab', { name: /今天.*7/ })).toBeVisible();
  await page
    .getByRole('button', { name: /星河 · 今日待办/ })
    .first()
    .click();
  await expect(page.getByRole('dialog')).toContainText('这是只读的任务说明。');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '查看全部', exact: true }).click();
  await expect(page).toHaveURL(/view=all/);
  await expect(page.getByText('星河 · 远期任务', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '下一页', exact: true }).click();
  await expect(page.getByText('星河 · 下一页任务', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('星河 · 下一页任务', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '账号与组织' }).click();
  await page.getByRole('menuitem', { name: '星河研发团队' }).click();
  await page.getByRole('menuitem', { name: '青屿工作室', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(tenantB + '/workbench'));
  await page.getByRole('tab', { name: /今天/ }).click();
  await expect(page.getByText('青屿独有 · 今日待办', { exact: true })).toBeVisible();
  await expect(page.getByText('星河 · 下一页任务', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '账号与组织' }).click();
  await page.getByRole('menuitem', { name: '退出登录' }).click();
  await expect(page.getByRole('heading', { name: '欢迎回来', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
test('permission loss removes restricted cached content while keeping the global account', async ({
  page,
}) => {
  const api = await mockApi(page);
  await login(page);
  api.workbenchStatus = 403;
  await page.getByRole('button', { name: '刷新工作台' }).click();
  await expect(page.getByText('暂时无法访问这些内容')).toBeVisible();
  await expect(page.getByText('星河 · 今日待办', { exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(tenantA));
  await page.getByRole('button', { name: '账号与组织' }).click();
  await expect(page.getByRole('menuitem', { name: '退出登录' })).toBeVisible();
});
test('no organizations has a real empty state, and missing routes return to login', async ({
  page,
}) => {
  await mockApi(page, { noTenants: true });
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByText('还没有加入组织', { exact: true })).toBeVisible();
  await page.goto('/missing-page');
  await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible();
});
for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
]) {
  test('login and workspace stay within ' + viewport.width + 'px', async ({ page }) => {
    await page.setViewportSize(viewport);
    await mockApi(page);
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: '欢迎回来', exact: true })).toBeVisible();
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', viewport.width);
    await page.screenshot({
      path: 'test-results/login-' + viewport.width + '.png',
      fullPage: true,
    });
    await login(page);
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', viewport.width);
    // 030f673 起 line 页签的下划线伪元素（after:bottom-[-5px]）有意悬垂在 border-b 包装层外 1px，
    // overflow 为 visible 时不会产生真实滚动条，因此断言"实际可滚动"而非裸比较 scrollHeight。
    const tabsRow = page.locator('[data-slot="tabs-list"]').first().locator('..');
    const tabScroll = await tabsRow.evaluate(
      (el: {
        scrollHeight: number;
        clientHeight: number;
        scrollWidth: number;
        clientWidth: number;
      }) => {
        const style = (
          globalThis as unknown as {
            getComputedStyle: (node: unknown) => { overflowY: string; overflowX: string };
          }
        ).getComputedStyle(el);
        return {
          vertical: style.overflowY !== 'visible' && el.scrollHeight > el.clientHeight,
          horizontal: style.overflowX !== 'visible' && el.scrollWidth > el.clientWidth,
        };
      },
    );
    expect(tabScroll.vertical, '工作台页签不应产生纵向滚动').toBe(false);
    expect(tabScroll.horizontal, '工作台页签不应产生横向滚动').toBe(false);
    await page.screenshot({
      path: 'test-results/workbench-' + viewport.width + '.png',
      fullPage: true,
    });
  });
}
