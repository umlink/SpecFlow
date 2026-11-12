import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const requirementId = '00000000-0000-4000-8000-000000000012';
type ScrollNode = { scrollHeight: number; clientHeight: number; scrollTop: number };

test('comment editing covers empty space and scrolls long content (Mock API)', async ({ page }) => {
  await mockApi(page, { authenticated: true });
  await page.goto(`/organizations/${tenantA}/projects/${projectId}/requirements/${requirementId}`);
  const comment = page.getByLabel('评论内容', { exact: true });
  await expect(comment).toBeEditable();
  const wrapper = comment.locator('..');
  for (const content of ['', '已有一行']) {
    await comment.fill(content);
    await wrapper.scrollIntoViewIfNeeded();
    const box = await wrapper.boundingBox();
    const editableBox = await comment.boundingBox();
    if (!box || !editableBox) throw new Error('Missing comment editor dimensions');
    expect(box.height).toBeCloseTo(100, 0);
    expect(editableBox.height).toBeGreaterThanOrEqual(box.height - 1);
    await comment.evaluate((node: { blur(): void }) => node.blur());
    await wrapper.scrollIntoViewIfNeeded();
    const target = await wrapper.boundingBox();
    if (!target) throw new Error('Missing comment click target');
    await page.mouse.click(target.x + 30, target.y + target.height - 12);
    await expect(comment).toBeFocused();
    await page.keyboard.insertText('追加');
    await expect(comment).toContainText('追加');
    expect((await comment.innerText()).replace('追加', '')).toBe(content);
  }
  await comment.fill(Array.from({ length: 6 }, (_, i) => `第 ${i + 1} 行`).join('\n'));
  const scroll = wrapper.locator('..');
  await expect
    .poll(() => scroll.evaluate((node: ScrollNode) => node.clientHeight))
    .toBeGreaterThan(100);
  expect(await scroll.evaluate((node: ScrollNode) => node.clientHeight)).toBeLessThanOrEqual(300);
  await comment.fill(Array.from({ length: 40 }, (_, i) => `第 ${i + 1} 行`).join('\n'));
  await expect.poll(() => scroll.evaluate((node: ScrollNode) => node.clientHeight)).toBe(300);
  expect(await scroll.evaluate((node: ScrollNode) => node.scrollHeight > node.clientHeight)).toBe(
    true,
  );
  await comment.press('ControlOrMeta+End');
  await expect.poll(() => scroll.evaluate((node: ScrollNode) => node.scrollTop)).toBeGreaterThan(0);
  await comment.press('ControlOrMeta+a');
  await comment.press('Backspace');
  await expect(comment).toHaveText('');
  await expect.poll(() => scroll.evaluate((node: ScrollNode) => node.clientHeight)).toBe(100);
});

test('fill and fullscreen editors cover the input area and retain content (Mock API)', async ({
  page,
}) => {
  await mockApi(page, { authenticated: true });
  await page.goto(`/organizations/${tenantA}/projects/${projectId}/tasks`);
  await page.getByRole('button', { name: '新建任务', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新建任务', exact: true });
  const editor = page.getByLabel('任务描述', { exact: true });
  await expect(editor).toBeEditable();
  for (const fullscreen of [false, true]) {
    if (fullscreen) await dialog.getByRole('button', { name: '全屏编辑', exact: true }).click();
    await editor.fill('保留任务正文');
    const wrapper = editor.locator('..');
    await wrapper.scrollIntoViewIfNeeded();
    const box = await wrapper.boundingBox();
    const editableBox = await editor.boundingBox();
    if (!box || !editableBox) throw new Error('Missing task editor dimensions');
    expect(box.height).toBeGreaterThan(100);
    expect(editableBox.height).toBeGreaterThanOrEqual(box.height - 1);
    await editor.evaluate((node: { blur(): void }) => node.blur());
    await page.mouse.click(box.x + 30, box.y + box.height - 12);
    await expect(editor).toBeFocused();
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(editor).toHaveText('保留任务正文');
  await expect(dialog.getByRole('button', { name: '全屏编辑', exact: true })).toBeVisible();
});
