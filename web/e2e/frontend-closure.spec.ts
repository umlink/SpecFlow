import { expect, test } from '@playwright/test';
import { fixtureIterationId, fixtureTaskId, mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const base = `/organizations/${tenantA}/projects/${projectId}`;
const project = (overrides: { canManage?: boolean; status?: 'active' | 'archived' } = {}) => ({
  id: projectId,
  key: 'FLOW',
  name: '协作平台',
  description: null,
  startDate: null,
  endDate: null,
  status: 'active',
  version: 0,
  leader: { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' },
  ...overrides,
});
const referenceId = '00000000-0000-4000-8000-000000000090';

test('invitation credentials stay in fragments through login and registration', async ({
  page,
}) => {
  await mockApi(page);
  const token = 'invitation-fragment-only';
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.route('**/api/invitations/inspect', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        data: {
          type: 'member',
          tenantName: '测试组织',
          expiresAt: '2026-12-01T00:00:00Z',
          availability: 'available',
        },
        success: true,
        message: 'OK',
        requestId: 'invitation',
      }),
    }),
  );
  await page.goto(`/invitations/accept#token=${token}`);
  await page.getByRole('link', { name: '登录后加入' }).click();
  expect(new URL(page.url()).search).toBe('');
  await page.getByRole('link', { name: '注册', exact: true }).click();
  expect(new URL(page.url()).search).toBe('');
  await page.getByRole('link', { name: '去登录' }).click();
  expect(new URL(page.url()).search).toBe('');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('button', { name: '接受邀请并加入' })).toBeVisible();
  expect(new URL(page.url()).hash).toBe(`#token=${token}`);
  expect(requests.some((url) => new URL(url).search.includes(token))).toBe(false);
});

for (const width of [1440, 1280, 1024]) {
  test(`attachment removal and project permissions at ${width}px (Mock API)`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page, { authenticated: true, iterationStatus: 'planned' });
    let mounted = true;
    let archived = false;
    let canManage = true;
    let unlinks = 0;
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const respond = (data: unknown) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            code: 0,
            data,
            success: true,
            message: 'OK',
            requestId: 'closure',
          }),
        });
      if (
        url.pathname === `/api/tenants/${tenantA}/projects/${projectId}` &&
        request.method() === 'GET'
      )
        return respond(project({ canManage, status: archived ? 'archived' : 'active' }));
      if (url.pathname.endsWith('/attachments') && request.method() === 'GET')
        return respond({
          items: mounted
            ? [
                {
                  id: '00000000-0000-4000-8000-000000000091',
                  referenceId,
                  referenceType: 'mount',
                  originalName: '验收记录.txt',
                  mimeType: 'text/plain',
                  sizeBytes: 12,
                  uploaderId: project().leader.id,
                  status: 'active',
                  expiresAt: null,
                  createdAt: '2026-11-01T00:00:00Z',
                  contentPath: '/content',
                  stableReference: 'attachment',
                },
              ]
            : [],
        });
      if (
        url.pathname.endsWith(`/attachment-references/${referenceId}`) &&
        request.method() === 'DELETE'
      ) {
        expect(url.searchParams.get('version')).toBe('0');
        unlinks++;
        mounted = false;
        return route.fulfill({ status: 204 });
      }
      return route.fallback();
    });
    await page.goto(`${base}/tasks/${fixtureTaskId}`);
    await page.getByRole('button', { name: '移除 验收记录.txt 的挂载' }).click();
    expect(unlinks).toBe(0);
    const confirmation = page.getByRole('dialog', { name: '移除附件挂载' });
    await expect(confirmation).toBeVisible();
    await page.screenshot({
      path: info.outputPath(`unlink-confirm-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await confirmation.getByRole('button', { name: '确认移除' }).click();
    await expect(page.getByText('验收记录.txt', { exact: true })).toHaveCount(0);
    expect(unlinks).toBe(1);

    canManage = false;
    await page.goto(`${base}/iterations/${fixtureIterationId}`);
    await page.reload();
    await expect(page.getByRole('heading', { name: '迭代一' })).toBeVisible();
    await expect(page.getByRole('button', { name: '开始迭代' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: '设置', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '上传附件' })).toBeDisabled();

    archived = true;
    mounted = true;
    await page.goto(`${base}/tasks/${fixtureTaskId}`);
    await page.reload();
    await expect(page.getByRole('button', { name: '上传附件' })).toBeDisabled();
    await expect(page.getByRole('button', { name: '移除 验收记录.txt 的挂载' })).toBeDisabled();
    await page.screenshot({
      path: info.outputPath(`archived-task-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    expect(errors).toEqual([]);
  });
}
