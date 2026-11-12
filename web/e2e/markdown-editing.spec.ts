import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

const project = '00000000-0000-4000-8000-000000000010';
const requirement = '00000000-0000-4000-8000-000000000012';
const imageId = '01900000-0000-7000-8000-000000000001';

test('requirement editor preserves code selection, edits table dimensions and persists proportional image width (Mock API)', async ({
  page,
}) => {
  await mockApi(page, { authenticated: true });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/attachments', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          json: {
            code: 0,
            success: true,
            message: 'OK',
            requestId: 'image',
            data: {
              id: imageId,
              originalName: '截图.png',
              mimeType: 'image/png',
              sizeBytes: 100,
              uploaderId: '01900000-0000-7000-8000-000000000003',
              status: 'temp',
              expiresAt: '2027-01-01T00:00:00Z',
              createdAt: '2026-11-06T00:00:00Z',
              contentPath: `/api/tenants/${tenantA}/projects/${project}/attachments/${imageId}/content`,
              stableReference: `aiflow-attachment:${imageId}`,
            },
          },
        })
      : route.fallback(),
  );
  await page.route(`**/attachments/${imageId}/content`, (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="green"/></svg>',
    }),
  );
  await page.goto(`/organizations/${tenantA}/projects/${project}/requirements/${requirement}`);
  await page.getByRole('button', { name: '编辑需求概述', exact: true }).click();
  const editor = page.getByLabel('需求描述', { exact: true });
  const card = page.locator('[data-slot="card"]').filter({ has: editor });
  await editor.fill('before selected after');
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft');
  for (let i = 0; i < 8; i++) await page.keyboard.press('Shift+ArrowLeft');
  expect(await page.evaluate('window.getSelection()?.toString()')).toBe('selected');
  await card.getByRole('button', { name: '行内代码', exact: true }).click();
  await expect(editor.locator('p code')).toHaveText('selected');
  await expect(editor.locator('pre')).toHaveCount(0);
  await expect(editor.locator('p')).toHaveText('before selected after');
  await card.getByRole('button', { name: '撤销', exact: true }).click();
  await card.getByRole('button', { name: '文本样式', exact: true }).click();
  await page.getByRole('menuitem', { name: '独立代码块', exact: true }).click();

  await expect(editor.locator('pre')).toHaveText('selected');
  await expect(editor.locator('p').first()).toHaveText('before ');
  await expect(editor.locator('p').last()).toHaveText(' after');
  await editor.press('Control+End');
  await editor.press('Enter');
  await card.getByRole('button', { name: '插入表格' }).click();
  await page.getByRole('menuitem', { name: '插入 2 行 4 列表格', exact: true }).click();
  await expect(editor.locator('tr')).toHaveCount(2);
  await expect(editor.locator('tr').first().locator('th,td')).toHaveCount(4);
  await editor.locator('th').first().click();
  await page.keyboard.type('cell');
  await card.getByRole('button', { name: '插入表格' }).click();
  await page.getByRole('menuitem', { name: '在下方插入行', exact: true }).click();
  await expect(editor.locator('tr')).toHaveCount(3);
  await card.getByRole('button', { name: '插入表格' }).click();
  await page.getByRole('menuitem', { name: '在右侧插入列', exact: true }).click();
  await expect(editor.locator('tr').first().locator('th,td')).toHaveCount(5);
  await card.getByRole('button', { name: '插入表格' }).click();
  await page.getByRole('menuitem', { name: '删除当前列', exact: true }).click();
  await expect(editor.locator('tr').first().locator('th,td')).toHaveCount(4);
  await editor.press('Control+End');
  await editor.press('ArrowDown');
  await card
    .getByLabel('选择正文图片')
    .setInputFiles({ name: '截图.png', mimeType: 'image/png', buffer: Buffer.from('image') });
  const image = editor.getByRole('img', { name: '截图.png' });
  await expect(image).toBeVisible();
  await image.click();
  const handle = editor.getByRole('button', { name: '等比调整图片宽度', exact: true });
  await expect(handle).toBeVisible();
  const initialWidth = (await image.boundingBox())?.width;
  if (!initialWidth) throw new Error('Missing image dimensions');
  const expectedWidth = Math.round(initialWidth - 120);
  const box = await handle.boundingBox();
  if (!box) throw new Error('Missing resize handle');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 120, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(async () => Math.round((await image.boundingBox())?.width ?? 0))
    .toBe(expectedWidth);
  const resized = await image.boundingBox();
  expect((resized?.width ?? 0) / (resized?.height ?? 1)).toBeCloseTo(2, 1);
  await image.click();
  await expect(editor.getByRole('button', { name: '从右上角等比调整图片宽度' })).toBeVisible();
  await editor.getByRole('button', { name: '图片居中', exact: true }).click();
  const topHandle = editor.getByRole('button', { name: '从右上角等比调整图片宽度' });
  await topHandle.focus();
  await topHandle.press('ArrowRight');
  const centeredWidth = expectedWidth + 16;
  const saving = page.waitForRequest(
    (request) =>
      request.method() === 'PATCH' && request.url().endsWith(`/requirements/${requirement}`),
  );
  await page.getByRole('button', { name: '保存', exact: true }).click();
  const saved: unknown = (await saving).postDataJSON();
  expect(saved).toMatchObject({
    documents: { descriptionMd: { version: 1, content: { type: 'doc' } } },
  });
  const preview = page.getByRole('button', { name: '预览图片 截图.png' });
  await expect(preview).toBeVisible();
  await expect(preview.locator('img')).toHaveCSS('width', `${centeredWidth}px`);
  const previewImage = preview.locator('img');
  const previewBox = await previewImage.boundingBox();
  const imageRow = await previewImage
    .locator('xpath=ancestor::*[@data-node-view-wrapper]')
    .boundingBox();
  expect(
    Math.abs(
      (previewBox?.x ?? 0) +
        (previewBox?.width ?? 0) / 2 -
        ((imageRow?.x ?? 0) + (imageRow?.width ?? 0) / 2),
    ),
  ).toBeLessThan(2);
  await preview.click();
  await expect(page.getByRole('dialog', { name: '截图.png', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '编辑需求概述', exact: true }).click();
  await expect(editor.getByRole('img', { name: '截图.png' })).toHaveCSS(
    'width',
    `${centeredWidth}px`,
  );
  await expect(editor.locator('pre')).toHaveText('selected');
  await expect(editor.locator('tr')).toHaveCount(3);
  expect(errors).toEqual([]);
});
