import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

const project = '00000000-0000-4000-8000-000000000010';
const imageId = '01900000-0000-7000-8000-000000000001';
const fileId = '01900000-0000-7000-8000-000000000002';
test('uploads body images and file links without mounting independent attachments (Mock API)', async ({
  page,
}) => {
  await mockApi(page, { authenticated: true });
  const uploaded: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK9sAAAAASUVORK5CYII=',
    'base64',
  );
  await page.route('**/attachments', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const image = uploaded.length === 0;
    const id = image ? imageId : fileId;
    uploaded.push(id);
    return route.fulfill({
      json: {
        code: 0,
        success: true,
        message: 'OK',
        requestId: 'body-resource',
        data: {
          id,
          originalName: image ? '截图.png' : '说明.pdf',
          mimeType: image ? 'image/png' : 'application/pdf',
          sizeBytes: 100,
          uploaderId: '01900000-0000-7000-8000-000000000003',
          status: 'temp',
          expiresAt: '2027-01-01T00:00:00Z',
          createdAt: '2026-11-06T00:00:00Z',
          contentPath: `/api/tenants/${tenantA}/projects/${project}/attachments/${id}/content`,
          stableReference: `aiflow-attachment:${id}`,
        },
      },
    });
  });
  await page.route(`**/attachments/${imageId}/content`, (route) =>
    route.fulfill({ contentType: 'image/png', body: png }),
  );
  await page.goto(`/organizations/${tenantA}/projects/${project}/tasks`);
  await page.getByRole('button', { name: '新建任务', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新建任务', exact: true });
  await dialog.getByLabel('标题', { exact: true }).fill('正文资源独立于附件');
  const editor = dialog.getByLabel('任务描述', { exact: true });
  await editor.fill('正文内容');
  const input = dialog.getByLabel('选择正文附件');
  const imageInput = dialog.getByLabel('选择正文图片');
  await imageInput.setInputFiles({ name: '截图.png', mimeType: 'image/png', buffer: png });
  await dialog.getByRole('button', { name: '全屏编辑', exact: true }).click();
  const fullScreen = page.getByRole('dialog', { name: '任务描述全屏编辑', exact: true });
  await expect(fullScreen).toBeVisible();
  await expect(fullScreen.getByLabel('任务描述', { exact: true })).toContainText('正文内容');
  await fullScreen.getByRole('button', { name: '退出全屏', exact: true }).click();
  await expect(dialog).toBeVisible();
  const image = dialog.getByRole('img', { name: '截图.png' });
  await expect(image).toBeVisible();
  await expect
    .poll(() =>
      image.evaluate(
        (element: unknown) =>
          typeof element === 'object' &&
          element !== null &&
          'complete' in element &&
          element.complete === true &&
          'naturalWidth' in element &&
          typeof element.naturalWidth === 'number' &&
          element.naturalWidth > 0,
      ),
    )
    .toBe(true);
  await input.setInputFiles({
    name: '说明.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4'),
  });
  await expect(dialog.locator('[data-body-file]')).toHaveText('说明.pdf');
  await expect(dialog.locator('[data-body-file] svg')).toHaveCount(2);
  const requestPromise = page.waitForRequest(
    (request) => request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/tasks'),
  );
  await dialog.getByRole('button', { name: '创建任务', exact: true }).click();
  const body: unknown = (await requestPromise).postDataJSON();
  expect(body).toMatchObject({
    descriptionMd: expect.stringContaining(`![截图.png](aiflow-attachment:${imageId})`),
  });
  expect(body).toMatchObject({
    descriptionMd: expect.stringContaining(`[说明.pdf](aiflow-attachment:${fileId} "说明.pdf")`),
  });
  expect(body).not.toHaveProperty('attachments');
  expect(uploaded).toEqual([imageId, fileId]);
  expect(errors).toEqual([]);
});
