import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA } from './support/api-fixture.js';
const projectId = '00000000-0000-4000-8000-000000000010';
const requirementId = '00000000-0000-4000-8000-000000000012';
const moduleId = '00000000-0000-4000-8000-000000000094';
const user = { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' };
const envelope = (data: unknown) => ({
  code: 0,
  data,
  message: 'OK',
  success: true,
  requestId: 'issue-fix',
});

test('execution conflict without an edit draft can reload and save a later title (Mock)', async ({
  page,
}) => {
  await mockApi(page, { authenticated: true });
  const caseId = '00000000-0000-4000-8000-000000000096';
  let current = {
    id: caseId,
    code: 'FLOW-C-2',
    projectId,
    requirementId,
    title: '冲突恢复用例',
    priority: 'P2',
    method: 'manual',
    state: 'active',
    executionStatus: 'pending',
    smokeStatus: 'pending',
    smokeNote: null,
    version: 0,
    createdBy: user,
    updatedBy: user,
    businessModule: null,
    assignee: user,
    createdAt: '2026-11-14T00:00:00Z',
    updatedAt: '2026-11-14T00:00:00Z',
    preconditionMd: null,
    basisText: null,
    sourceRefs: [],
    steps: [{ stepId: 's1', action: 'a', expected: 'b' }],
  };
  let savedVersion: number | undefined;
  await page.route('**/api/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    const json = (data: unknown) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify(envelope(data)) });
    if (path.endsWith(`/test-cases/${caseId}/execution-status`)) {
      current = { ...current, version: 1, executionStatus: 'passed' };
      return route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          code: 1007,
          data: null,
          message: 'Version changed',
          requestId: 'conflict',
        }),
      });
    }
    if (path.endsWith(`/test-cases/${caseId}`)) {
      if (req.method() === 'PATCH') {
        const body = z.object({ version: z.number(), title: z.string() }).parse(req.postDataJSON());
        savedVersion = body.version;
        current = { ...current, title: body.title, version: 2 };
      }
      return json(current);
    }
    if (path.endsWith('/test-cases'))
      return json({ items: [current], total: 1, pageInfo: { hasMore: false, nextCursor: null } });
    if (path.endsWith('/defects'))
      return json({ items: [], total: 0, pageInfo: { hasMore: false, nextCursor: null } });
    return route.fallback();
  });
  await page.goto(`/organizations/${tenantA}/projects/${projectId}/test-cases`);
  await page.getByRole('button', { name: '冲突恢复用例', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: /测试用例详情：/ });
  await drawer.getByRole('button', { name: '测试状态', exact: true }).click();
  await page.getByRole('menuitemradio', { name: '测试失败', exact: true }).click();
  await drawer.getByRole('button', { name: '加载最新数据', exact: true }).click();
  await expect(drawer.getByRole('button', { name: '测试状态', exact: true })).toContainText(
    '测试通过',
  );
  await drawer.getByRole('button', { name: '冲突恢复用例', exact: true }).click();
  await drawer.getByLabel('用例名称', { exact: true }).fill('恢复后名称');
  await drawer.getByLabel('用例名称', { exact: true }).press('Tab');
  await expect.poll(() => savedVersion).toBe(1);
  await expect(drawer.getByRole('button', { name: '恢复后名称', exact: true })).toBeVisible();
});

test('title-only requirement creation delegates its initial table to the server (Mock)', async ({
  page,
}) => {
  await mockApi(page, { authenticated: true });
  let body: unknown;
  await page.route('**/api/**', async (route) => {
    if (
      route.request().method() === 'POST' &&
      new URL(route.request().url()).pathname.endsWith('/requirements')
    ) {
      body = route.request().postDataJSON();
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 1016,
          success: false,
          data: null,
          message: 'Fixture submit captured',
          requestId: 'issue-fix',
        }),
      });
    }
    return route.fallback();
  });
  await page.goto(`/organizations/${tenantA}/projects/${projectId}/requirements`);
  await page.getByRole('button', { name: '新建需求', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新建需求', exact: true });
  await dialog.getByLabel('标题', { exact: true }).fill('仅填写标题');
  await dialog.getByRole('button', { name: '创建需求', exact: true }).click();
  await expect(dialog.getByText('Fixture submit captured')).toBeVisible();
  expect(body).toMatchObject({
    title: '仅填写标题',
    descriptionMd: null,
  });
  expect(body).not.toHaveProperty('documents.descriptionMd');
});

test('new test-case form resets after success and confirmed discard (Mock)', async ({ page }) => {
  await mockApi(page, { authenticated: true });
  const pageData = (items: unknown[]) => ({
    items,
    total: items.length,
    pageInfo: { hasMore: false, nextCursor: null },
  });
  await page.route('**/api/**', async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    const json = (data: unknown) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify(envelope(data)) });
    if (path.endsWith('/content-change-context'))
      return json({
        currentSourceSnapshotId: null,
        latestChangeRevision: 0,
        changeNotice: null,
      });
    if (path.endsWith('/business-modules'))
      return json({
        ...pageData([{ id: moduleId, name: '账号登录', version: 0, requirementId }]),
        version: 0,
      });
    if (path.endsWith('/test-cases') && request.method() === 'GET') return json(pageData([]));
    if (path.endsWith(`/requirements/${requirementId}/test-cases`) && request.method() === 'POST') {
      const body = z
        .object({
          title: z.string(),
          steps: z.array(z.object({ action: z.string(), expected: z.string() })),
        })
        .parse(request.postDataJSON());
      return json({
        id: '00000000-0000-4000-8000-000000000095',
        code: 'FLOW-C-1',
        projectId,
        requirementId,
        ...body,
        steps: body.steps.map((s, n) => ({ ...s, stepId: `s${n}` })),
        businessModule: { id: moduleId, name: '账号登录' },
        assignee: user,
        priority: 'P2',
        method: 'manual',
        state: 'active',
        executionStatus: 'pending',
        smokeStatus: 'pending',
        smokeNote: null,
        version: 0,
        createdBy: user,
        updatedBy: user,
        createdAt: '2026-11-14T00:00:00Z',
        updatedAt: '2026-11-14T00:00:00Z',
        preconditionMd: null,
        basisText: null,
        sourceRefs: [],
      });
    }
    return route.fallback();
  });
  await page.goto(
    `/organizations/${tenantA}/projects/${projectId}/test-cases?requirementId=${requirementId}`,
  );
  await page.getByRole('button', { name: '新建用例', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新建测试用例', exact: true });
  await dialog.getByLabel('用例名称', { exact: true }).fill('首个用例');
  await dialog.getByRole('button', { name: '全屏查看' }).click();
  await expect(dialog.getByRole('button', { name: '退出全屏' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('button', { name: '全屏查看' })).toBeVisible();
  await expect(dialog.getByLabel('用例名称', { exact: true })).toHaveValue('首个用例');
  await dialog.getByRole('combobox', { name: '业务模块', exact: true }).click();
  await page.getByRole('option', { name: '账号登录', exact: true }).click();
  await dialog.getByRole('button', { name: '保存用例', exact: true }).click();
  await expect(dialog.getByText('请输入操作', { exact: true })).toBeVisible();
  await expect(dialog.getByText('预期至少 4 个字符', { exact: true })).toBeVisible();
  await dialog.getByRole('textbox', { name: '步骤 1 操作', exact: true }).fill('执行操作');
  await dialog.getByRole('textbox', { name: '步骤 1 预期', exact: true }).fill('返回结果');
  await dialog.getByRole('button', { name: '添加步骤' }).click();
  await expect(dialog.getByRole('textbox', { name: '步骤 2 操作', exact: true })).toBeFocused();
  await dialog.getByRole('button', { name: '删除步骤 2' }).click();
  await dialog.getByRole('button', { name: '保存用例', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole('button', { name: '新建用例', exact: true }).click();
  await expect(dialog.getByLabel('用例名称', { exact: true })).toHaveValue('');
  await dialog.getByLabel('用例名称', { exact: true }).fill('放弃的草稿');
  const discard = page.getByRole('alertdialog', { name: '放弃未保存的修改？' });
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await discard.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(discard).not.toBeVisible();
  await expect(dialog.getByLabel('用例名称', { exact: true })).toHaveValue('放弃的草稿');
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await discard.getByRole('button', { name: '放弃并关闭', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole('button', { name: '新建用例', exact: true }).click();
  await expect(dialog.getByLabel('用例名称', { exact: true })).toHaveValue('');
  const firstStep = dialog.getByRole('row').filter({
    has: page.getByRole('textbox', { name: '步骤 1 操作', exact: true }),
  });
  await expect(firstStep).toHaveCSS('display', 'table-row');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(firstStep).toHaveCSS('display', 'grid');
  await expect(dialog.getByRole('button', { name: '保存用例', exact: true })).toBeInViewport();
});
