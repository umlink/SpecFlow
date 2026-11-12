import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

const project = '00000000-0000-4000-8000-000000000010';
const requirement = '00000000-0000-4000-8000-000000000012';

for (const width of [1440, 1280, 1024]) {
  test(`table contextual row/column actions and reopening at ${width}px (Mock API)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page, { authenticated: true });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`/organizations/${tenantA}/projects/${project}/requirements/${requirement}`);
    await page.getByRole('button', { name: '编辑需求概述', exact: true }).click();
    const editor = page.getByLabel('需求描述', { exact: true });
    const card = page.locator('[data-slot="card"]').filter({ has: editor });
    const bubble = page.getByRole('button', { name: '表格操作', exact: true });
    await editor.fill('表格前文');
    await expect(bubble).toBeHidden();
    await editor.press('Enter');
    await card.getByRole('button', { name: '插入表格', exact: true }).click();
    await page.getByRole('menuitem', { name: '插入 2 行 3 列表格', exact: true }).click();
    const table = editor.locator('table').first();
    await table.locator('th').first().click();
    await page.keyboard.type('标记');
    const marked = table.locator('th,td').filter({ hasText: '标记' });
    await expect(bubble).toBeVisible();
    const action = async (name: string) => {
      await bubble.click();
      await page.getByRole('menuitem', { name, exact: true }).click();
    };
    await action('在下方插入行');
    await expect(table.locator('tr')).toHaveCount(3);
    await marked.click();
    await action('在上方插入行');
    await expect(table.locator('tr')).toHaveCount(4);
    await expect(table.locator('tr').nth(1)).toContainText('标记');
    await marked.click();
    await action('在左侧插入列');
    await expect(table.locator('tr').first().locator('th,td')).toHaveCount(4);
    await expect(table.locator('tr').nth(1).locator('th,td').nth(1)).toContainText('标记');
    await marked.click();
    await action('在右侧插入列');
    await expect(table.locator('tr').first().locator('th,td')).toHaveCount(5);
    await table.locator('tr').last().locator('th,td').last().click();
    await action('删除当前列');
    await expect(table.locator('tr').first().locator('th,td')).toHaveCount(4);
    await table.locator('tr').last().locator('th,td').first().click();
    await action('删除当前行');
    await expect(table.locator('tr')).toHaveCount(3);
    await card.getByRole('button', { name: '撤销', exact: true }).click();
    await expect(table.locator('tr')).toHaveCount(4);
    await card.getByRole('button', { name: '重做', exact: true }).click();
    await expect(table.locator('tr')).toHaveCount(3);
    await marked.click();
    await expect
      .poll(async () => {
        const buttonBox = await bubble.boundingBox();
        const cellBox = await marked.boundingBox();
        return Math.abs((buttonBox?.x ?? -1000) - (cellBox?.x ?? 0));
      })
      .toBeLessThan(12);
    await bubble.focus();
    await bubble.press('Enter');
    await expect(page.getByRole('menuitem', { name: '删除表格', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
    await marked.click();
    await bubble.click();
    await expect(page.getByRole('menuitem', { name: '删除表格', exact: true })).toBeVisible();
    await expect(page.getByRole('menu')).toHaveCSS('opacity', '1');
    await page.screenshot({ path: `test-results/table-context-${width}.png`, fullPage: true });
    await page.keyboard.press('Escape');
    await editor.locator(':scope > p').first().click();
    await expect(bubble).toBeHidden();

    const saving = page.waitForRequest(
      (request) =>
        request.method() === 'PATCH' && request.url().endsWith(`/requirements/${requirement}`),
    );
    await page.getByRole('button', { name: '保存', exact: true }).click();
    const body: unknown = (await saving).postDataJSON();
    expect(body).toMatchObject({
      documents: { descriptionMd: { version: 1, content: { type: 'doc' } } },
    });
    await expect(page.getByRole('button', { name: '编辑需求概述', exact: true })).toBeVisible();
    await page.reload();
    await expect(bubble).toHaveCount(0);
    await expect(page.locator('table').first().locator('tr')).toHaveCount(3);
    await page.getByRole('button', { name: '编辑需求概述', exact: true }).click();
    await expect(table.locator('tr')).toHaveCount(3);
    await expect(table.locator('tr').first().locator('th,td')).toHaveCount(4);
    await marked.click();
    await action('删除表格');
    await expect(editor.locator('table')).toHaveCount(0);
    await expect(bubble).toBeHidden();
    expect(errors).toEqual([]);
  });
}

test('table menu follows the active table, scrolling and full-screen editing (Mock API)', async ({
  page,
}) => {
  await mockApi(page, { authenticated: true });
  await page.goto(`/organizations/${tenantA}/projects/${project}/requirements/${requirement}`);
  await page.getByRole('button', { name: '编辑需求概述', exact: true }).click();
  const editor = page.getByLabel('需求描述', { exact: true });
  const card = page.locator('[data-slot="card"]').filter({ has: editor });
  const bubble = page.getByRole('button', { name: '表格操作', exact: true });
  await editor.fill('前文');
  await editor.press('Enter');
  await card.getByRole('button', { name: '插入表格', exact: true }).click();
  await page.getByRole('menuitem', { name: '插入 8 行 3 列表格', exact: true }).click();
  await editor.locator('th').first().click();
  await expect(bubble).toBeVisible();
  // Make the table taller than the editor so the first cell can leave its viewport.
  for (let i = 0; i < 4; i++) {
    await bubble.click();
    await page.getByRole('menuitem', { name: '在下方插入行', exact: true }).click();
  }
  await editor.locator('th').first().click();
  await bubble.click();
  await expect(page.getByRole('menuitem', { name: '删除表格', exact: true })).toBeVisible();
  // Scroll without moving the ProseMirror selection.
  await editor
    .locator('xpath=../..')
    .evaluate((element: { scrollTop: number; scrollHeight: number }) => {
      element.scrollTop = element.scrollHeight;
    });
  await expect(bubble).toBeHidden();
  await expect(page.getByRole('menu')).toBeHidden();
  await editor.locator('xpath=../..').evaluate((element: { scrollTop: number }) => {
    element.scrollTop = 0;
  });
  await expect(bubble).toBeVisible();
  await card.getByRole('button', { name: '全屏编辑', exact: true }).click();
  const full = page.getByRole('dialog', { name: '需求描述全屏编辑', exact: true });
  await full.locator('th').first().click();
  await expect(bubble).toBeVisible();
  await bubble.click();
  await page.getByRole('menuitem', { name: '在右侧插入列', exact: true }).click();
  await expect(full.locator('tr').first().locator('th,td')).toHaveCount(4);
  await full.getByRole('button', { name: '退出全屏', exact: true }).click();
  await editor.locator(':scope > p').last().click();
  await card.getByRole('button', { name: '插入表格', exact: true }).click();
  await page.getByRole('menuitem', { name: '插入 2 行 2 列表格', exact: true }).click();
  await expect(editor.locator('table')).toHaveCount(2);
  await editor.locator('table').last().locator('th').first().click();
  await bubble.click();
  await page.getByRole('menuitem', { name: '在下方插入行', exact: true }).click();
  await expect(editor.locator('table').last().locator('tr')).toHaveCount(3);
  await expect(editor.locator('table').first().locator('tr')).toHaveCount(12);
  await page.getByRole('button', { name: '保存', exact: true }).focus();
  await expect(bubble).toBeHidden();
});
