import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const requirementId = '00000000-0000-4000-8000-000000000012';
const path = `/organizations/${tenantA}/projects/${projectId}/requirements/${requirementId}`;

for (const width of [1440, 390]) {
  test(`standalone requirement edits preserve title layout and unrelated content at ${width}px (Mock)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const state = await mockApi(page);
    const writes: unknown[] = [];
    page.on('request', (request) => {
      if (
        request.method() === 'PATCH' &&
        new URL(request.url()).pathname.endsWith(`/requirements/${requirementId}`)
      ) {
        const body: unknown = request.postDataJSON();
        writes.push(body);
      }
    });
    await page.goto('/login');
    await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
    await page.getByLabel('密码', { exact: true }).fill('correct-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: /星河研发团队/ }).click();
    await page.goto(path);
    const title = page.getByRole('button', { name: '编辑需求名称', exact: true });
    await expect(title).toBeVisible();
    await title.hover();
    await expect(title.locator('svg')).toHaveCSS('opacity', '1');
    const overview = page.getByText('需求概述', { exact: true });
    const before = await overview.boundingBox();
    const titleBefore = await title.boundingBox();
    await title.click();
    const input = page.getByRole('textbox', { name: '需求标题', exact: true });
    await expect(input).toBeFocused();
    await expect(page.getByRole('button', { name: '保存', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '取消编辑', exact: true })).toHaveCount(0);
    const after = await overview.boundingBox();
    const titleAfter = await input.boundingBox();
    if (!before || !after || !titleBefore || !titleAfter) throw new Error('Missing layout bounds');
    expect(after.y).toBe(before.y);
    expect(titleAfter.height).toBe(titleBefore.height);
    const description = state.requirementDescription;
    const acceptance = state.requirementAcceptance;
    await input.fill('失焦自动保存的需求名称');
    await input.blur();
    await expect(title).toContainText('失焦自动保存的需求名称');
    expect(writes[0]).toEqual({ title: '失焦自动保存的需求名称', version: 0 });
    expect(state.requirementDescription).toBe(description);
    expect(state.requirementAcceptance).toBe(acceptance);
    await page.reload();
    await expect(title).toContainText('失焦自动保存的需求名称');
    for (const [field, button, label, other] of [
      ['descriptionMd', '编辑需求概述', '需求描述', '需求验收标准'],
      ['acceptanceCriteriaMd', '编辑验收标准', '需求验收标准', '需求描述'],
    ] as const) {
      await page.getByRole('button', { name: button, exact: true }).click();
      const editor = page.locator(`[contenteditable="true"][aria-label="${label}"]`);
      await expect(editor).toBeVisible();
      await expect(page.locator(`[contenteditable="true"][aria-label="${other}"]`)).toHaveCount(0);
      await expect(input).toHaveCount(0);
      await editor.fill(`独立保存 ${field}`);
      await page.getByRole('button', { name: '保存', exact: true }).click();
      await expect(editor).toHaveCount(0);
      const payload = z.record(z.string(), z.unknown()).parse(writes.at(-1));
      expect(Object.keys(payload).sort()).toEqual([field, 'documents', 'version'].sort());
      expect(Object.keys(z.record(z.string(), z.unknown()).parse(payload.documents))).toEqual([
        field,
      ]);
    }
    await expect(
      page.getByText('支持 Markdown；按时间从新到旧排列。', { exact: true }),
    ).toHaveCount(0);
    await page.screenshot({
      path: test.info().outputPath('requirement-edits.png'),
      fullPage: true,
    });
  });
}
