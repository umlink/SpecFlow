import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';
import { mermaidTemplates } from '../src/components/business/mermaid-templates.js';

const project = '00000000-0000-4000-8000-000000000010';
const requirement = '00000000-0000-4000-8000-000000000012';

for (const width of [1440, 1280, 1024]) {
  test(`Mermaid insertion, preview, error recovery and reopening at ${width}px (Mock API)`, async ({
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
    await editor.fill('前文 后文');
    for (let i = 0; i < 2; i++) await editor.press('ArrowLeft');
    await card.getByRole('button', { name: 'Mermaid 图表', exact: true }).click();
    await page.getByRole('menuitem', { name: '流程图', exact: true }).click();
    const block = editor.locator('[data-language="mermaid"]');
    const code = block.locator('code.language-mermaid');
    await expect(code).toContainText('flowchart TD');
    await expect(editor.locator('p').first()).toHaveText('前文 ');
    await expect(editor.locator('p').last()).toHaveText('后文');
    await block.getByRole('tab', { name: '预览', exact: true }).click();
    await expect(block.locator('svg')).toBeVisible();
    await expect(block.locator('svg')).toHaveCSS('font-family', /Inter/);
    await expect(code).toBeHidden();
    expect(await block.innerText()).not.toContain('flowchart TD');
    await page.screenshot({ path: `test-results/mermaid-${width}.png`, fullPage: true });
    await block.getByRole('tab', { name: '源码', exact: true }).click();
    await code.click();
    // The source remains the same ProseMirror code block across tab changes.
    // Select only this block, without replacing the surrounding document.
    await page.evaluate(`(() => {
      const code = document.querySelector('[data-language="mermaid"] code');
      if (!code) throw new Error('Missing Mermaid source');
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    })()`);
    await page.keyboard.insertText('invalid diagram syntax');
    await expect(code).toHaveText('invalid diagram syntax');
    await block.getByRole('tab', { name: '预览', exact: true }).click();
    await expect(block.getByRole('img', { name: 'Mermaid 图表语法错误' })).toBeVisible();
    await block.getByRole('tab', { name: '源码', exact: true }).click();
    await code.click();
    await page.evaluate(`(() => {
      const code = document.querySelector('[data-language="mermaid"] code');
      if (!code) throw new Error('Missing Mermaid source');
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    })()`);
    await page.keyboard.type('flowchart LR');
    await page.keyboard.press('Enter');
    await page.keyboard.type('  A[修正] --> B[完成]');
    expect(await code.textContent()).toBe('flowchart LR\n  A[修正] --> B[完成]');
    await block.getByRole('tab', { name: '预览', exact: true }).click();
    await expect(block.locator('svg')).toBeVisible();
    await expect(block.locator('svg')).toContainText('修正');
    const saving = page.waitForRequest(
      (request) =>
        request.method() === 'PATCH' && request.url().endsWith(`/requirements/${requirement}`),
    );
    await page.getByRole('button', { name: '保存', exact: true }).click();
    const body: unknown = (await saving).postDataJSON();
    expect(body).toMatchObject({
      descriptionMd: expect.stringContaining('```mermaid\nflowchart LR'),
      documents: {
        descriptionMd: {
          version: 1,
          content: {
            type: 'doc',
            content: [
              { type: 'paragraph' },
              {
                type: 'codeBlock',
                attrs: { language: 'mermaid' },
                content: [{ type: 'text', text: 'flowchart LR\n  A[修正] --> B[完成]' }],
              },
              { type: 'paragraph' },
            ],
          },
        },
      },
    });
    await expect(page.getByRole('button', { name: '编辑需求概述', exact: true })).toBeVisible();
    await page.reload();
    await expect(page.locator('svg').filter({ hasText: '修正' })).toBeVisible();
    const readOnlyBlock = page.locator('.node-codeBlock');
    await expect(readOnlyBlock.locator('[data-node-view-content]')).toBeHidden();
    expect(await readOnlyBlock.innerText()).not.toContain('flowchart LR');
    await page.getByRole('button', { name: '编辑需求概述', exact: true }).click();
    await expect(code).toHaveText('flowchart LR\n  A[修正] --> B[完成]');
    await expect(block.getByRole('tab', { name: '源码', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(errors).toEqual([]);
  });
}

test('all Mermaid type templates render using the pinned runtime (Mock API)', async ({ page }) => {
  await mockApi(page, { authenticated: true });
  await page.goto(`/organizations/${tenantA}/projects/${project}/requirements/${requirement}`);
  await page.getByRole('button', { name: '编辑需求概述', exact: true }).click();
  const editor = page.getByLabel('需求描述', { exact: true });
  const card = page.locator('[data-slot="card"]').filter({ has: editor });
  await card.getByRole('button', { name: '全屏编辑', exact: true }).click();
  const toolbar = page.getByRole('toolbar', { name: '需求描述格式工具栏', exact: true });
  for (const template of mermaidTemplates) {
    await toolbar.getByRole('button', { name: 'Mermaid 图表', exact: true }).click();
    await page.getByRole('menuitem', { name: template.label, exact: true }).click();
    const block = editor.locator('[data-language="mermaid"]').last();
    expect(await block.locator('code.language-mermaid').textContent()).toBe(template.source);
    await block.getByRole('tab', { name: '预览', exact: true }).click();
    await expect(block.locator('svg')).toBeVisible();
    await expect(block.locator('svg')).toHaveCSS('font-family', /Inter/);
    await expect(block.getByRole('img', { name: 'Mermaid 图表语法错误' })).toHaveCount(0);
    await block
      .locator('svg')
      .screenshot({ path: `test-results/mermaid-theme-${template.label}.png` });
    await block.getByRole('tab', { name: '源码', exact: true }).click();
    await block.locator('code.language-mermaid').click();
  }
  await expect(editor.locator('[data-language="mermaid"]')).toHaveCount(mermaidTemplates.length);
});
