import { expect, test } from '@playwright/test';
import { mockApi, tenantA, fixtureIterationId } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const requirementId = '00000000-0000-4000-8000-000000000012';
const projectPath = `/organizations/${tenantA}/projects/${projectId}`;

for (const width of [1440, 1280, 1024]) {
  test(`shared Markdown comments and iteration goals at ${width}px (Mock API)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page, { authenticated: true });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${projectPath}/requirements/${requirementId}`);
    const commentsTab = page.getByRole('tab', { name: /评论/ });
    if (await commentsTab.count()) await commentsTab.click();
    const comment = page.getByLabel('评论内容', { exact: true });
    await expect(comment).toHaveAttribute('contenteditable', 'true');
    await comment.fill('统一评论正文');
    await comment.press('ControlOrMeta+a');
    await comment.press('ControlOrMeta+b');
    const publish = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/comments'),
    );
    await page.getByRole('button', { name: '发布评论', exact: true }).click();
    expect((await publish).postDataJSON()).toMatchObject({ bodyMd: '**统一评论正文**' });
    await expect(comment).toHaveText('');
    await page.screenshot({ path: `test-results/markdown-comment-${width}.png`, fullPage: true });
    await expect(page.locator('li strong').filter({ hasText: '统一评论正文' })).toBeVisible();
    await page.reload();
    if (await commentsTab.count()) await commentsTab.click();
    await expect(page.locator('li strong').filter({ hasText: '统一评论正文' })).toBeVisible();

    await page.goto(`${projectPath}/iterations/${fixtureIterationId}`);
    await page.getByRole('button', { name: '编辑名称与目标', exact: true }).click();
    const goal = page.getByLabel('迭代目标', { exact: true });
    await expect(goal).toHaveAttribute('contenteditable', 'true');
    await goal.fill('统一迭代目标');
    await goal.press('ControlOrMeta+a');
    await goal.press('ControlOrMeta+b');
    await page.getByRole('button', { name: '预览', exact: true }).click();
    await expect(page.locator('strong').filter({ hasText: '统一迭代目标' })).toBeVisible();
    await page.getByRole('button', { name: '继续编辑', exact: true }).click();
    await expect(goal).toHaveText('统一迭代目标');
    await page.screenshot({
      path: `test-results/markdown-goal-editor-${width}.png`,
      fullPage: true,
    });
    const save = page.waitForRequest(
      (request) =>
        request.method() === 'PATCH' && request.url().endsWith(`/iterations/${fixtureIterationId}`),
    );
    await page.getByRole('button', { name: '保存', exact: true }).click();
    expect((await save).postDataJSON()).toMatchObject({ goalMd: '**统一迭代目标**' });
    await expect(page.getByRole('button', { name: '编辑名称与目标', exact: true })).toBeVisible();
    await page.reload();
    await expect(page.locator('strong').filter({ hasText: '统一迭代目标' })).toBeVisible();
    await page.screenshot({ path: `test-results/markdown-usage-${width}.png`, fullPage: true });
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
      true,
    );
    expect(errors).toEqual([]);
  });
}
