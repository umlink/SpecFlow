import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA } from './support/api-fixture.js';
const projectId = '00000000-0000-4000-8000-000000000010';
const requirementId = '00000000-0000-4000-8000-000000000012';
const moduleId = '00000000-0000-4000-8000-000000000080';
const userId = '00000000-0000-4000-8000-000000000003';

for (const width of [1440, 1024])
  test(`business module CRUD at ${width}px (Mock)`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 960 });
    await mockApi(page, { authenticated: true });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let version = 0;
    let items: { id: string; requirementId: string; name: string; version: number }[] = [];
    const batches: string[][] = [];
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      const json = (data: unknown) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            code: 0,
            success: true,
            message: 'OK',
            requestId: 'fixture',
            data,
          }),
        });
      if (url.pathname.endsWith('/business-modules/batch')) {
        const body = z
          .object({ names: z.array(z.string()), version: z.number() })
          .parse(request.postDataJSON());
        batches.push(body.names);
        for (const name of body.names)
          if (!items.some((item) => item.name === name))
            items.push({ id: moduleId, requirementId, name, version: 0 });
        version++;
        return json({ items, version });
      }
      if (url.pathname.endsWith(`/business-modules/${moduleId}`)) {
        if (request.method() === 'DELETE') items = [];
        else {
          const body = z.object({ name: z.string() }).parse(request.postDataJSON());
          items = items.map((item) => ({ ...item, name: body.name, version: item.version + 1 }));
        }
        version++;
        return json({ items, version });
      }
      if (url.pathname.endsWith(`/requirements/${requirementId}/business-modules`))
        return json({ items, version });
      return route.fallback();
    });
    await page.goto(
      `/organizations/${tenantA}/projects/${projectId}/requirements/${requirementId}`,
    );
    await expect(page.getByRole('heading', { name: '统一登录体验' })).toBeVisible();
    await page.getByRole('button', { name: '新增模块', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '新增业务模块', exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: '业务模块名称', exact: true }).fill('账号模块');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByText('账号模块', { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath(`modules-tags-${width}.png`), fullPage: true });
    await page.getByRole('button', { name: '编辑模块 账号模块', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '编辑业务模块', exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath(`modules-edit-${width}.png`), fullPage: true });
    await page.getByRole('textbox', { name: '业务模块名称', exact: true }).fill('登录模块');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await expect(
      page.getByRole('button', { name: '编辑模块 登录模块', exact: true }),
    ).toBeVisible();
    expect(batches).toEqual([['账号模块']]);
    await expect(page.getByRole('button', { name: '删除模块 登录模块', exact: true })).toHaveCount(
      0,
    );
    await page.getByRole('button', { name: '编辑模块 登录模块', exact: true }).click();
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: '删除模块 登录模块', exact: true }).click();
    await expect(page.getByText('暂无业务模块，请手动添加或复制给 AI 生成。')).toBeVisible();
    expect(errors).toEqual([]);
  });

test('test cases show unified empty state, filter owners/modules and export XMind (Mock)', async ({
  page,
}, info) => {
  await mockApi(page, { authenticated: true });
  const seen: string[] = [];
  let downloadQuery = '';
  await page.route('**/api/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    const json = (data: unknown) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ code: 0, success: true, message: 'OK', requestId: 'fixture', data }),
      });
    if (url.pathname.endsWith('/test-cases.xmind')) {
      downloadQuery = url.search;
      return route.fulfill({
        contentType: 'application/octet-stream',
        headers: { 'content-disposition': 'attachment; filename="test-cases.xmind"' },
        body: 'mock-xmind-file',
      });
    }
    if (url.pathname.endsWith('/test-cases')) {
      seen.push(url.search);
      return json({ items: [], total: 0, pageInfo: { hasMore: false, nextCursor: null } });
    }
    if (url.pathname.endsWith('/business-modules'))
      return json({
        items: [{ id: moduleId, requirementId, name: '登录模块', version: 0 }],
        total: 1,
        pageInfo: { nextCursor: null, hasMore: false },
      });
    return route.fallback();
  });
  await page.goto(
    `/organizations/${tenantA}/projects/${projectId}/test-cases?requirementId=${requirementId}`,
  );
  await expect(page.getByRole('columnheader', { name: /用例名称/ })).toBeVisible();
  await expect(page.getByText('当前范围还没有测试用例。', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: '业务模块', exact: true }).click();
  await page.getByRole('option', { name: '登录模块', exact: true }).click();
  await page.getByRole('combobox', { name: '责任人', exact: true }).click();
  await page.getByRole('option', { name: '林沐', exact: true }).click();
  await expect
    .poll(() =>
      seen.some(
        (query) =>
          query.includes('businessModuleId=' + moduleId) && query.includes('assigneeId=' + userId),
      ),
    )
    .toBe(true);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出', exact: true }).click();
  await page.getByRole('menuitem', { name: 'XMind', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('test-cases.xmind');
  expect(downloadQuery).toContain('businessModuleId=' + moduleId);
  expect(downloadQuery).toContain('assigneeId=' + userId);
  await page.screenshot({ path: info.outputPath('test-cases-empty.png'), fullPage: true });
  await page.getByRole('button', { name: '新建用例', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新建测试用例', exact: true });
  await expect(dialog.getByLabel('用例名称', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('combobox', { name: '业务模块', exact: true })).toBeVisible();
  await expect(dialog.getByRole('combobox', { name: '责任人', exact: true })).toContainText('林沐');
  await expect(dialog.getByText('测试目的', { exact: true })).toHaveCount(0);
  await expect(dialog.getByText('测试数据', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('test-case-create.png'), fullPage: true });
});

test('test case import selects a format, downloads templates and reports skipped rows (Mock)', async ({
  page,
}, info) => {
  await mockApi(page, { authenticated: true });
  const formats: string[] = [];
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (data: unknown) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ code: 0, success: true, message: 'OK', requestId: 'fixture', data }),
      });
    if (url.pathname.endsWith('/test-cases'))
      return json({ items: [], total: 0, pageInfo: { nextCursor: null, hasMore: false } });
    if (url.pathname.endsWith('/content-change-context'))
      return json({
        currentSourceSnapshotId: null,
        latestChangeRevision: 0,
        changeNotice: null,
      });
    if (url.pathname.endsWith('/business-modules'))
      return json({
        items: [{ id: moduleId, requirementId, name: '登录模块', version: 0 }],
        version: 0,
      });
    if (url.pathname.endsWith('/test-case-import-template')) {
      const format = url.searchParams.get('format');
      return route.fulfill({
        contentType:
          format === 'xmind'
            ? 'application/vnd.xmind.workbook'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        headers: {
          'content-disposition': `attachment; filename="test-case-import-template.${format}"`,
        },
        body: 'template',
      });
    }
    if (url.pathname.endsWith('/test-case-imports') && request.method() === 'POST') {
      formats.push(url.searchParams.get('format') ?? '');
      expect(request.headerValue('Idempotency-Key')).toBeTruthy();
      return json({
        importedCount: 1,
        duplicateCount: 2,
        invalidCount: 1,
        skippedCount: 3,
        errors: [{ row: 3, title: '权限登录', reason: '业务模块“权限模块”未匹配当前需求。' }],
      });
    }
    if (url.pathname.endsWith('/test-cases.xlsx') || url.pathname.endsWith('/test-cases.xmind'))
      return route.fulfill({
        contentType: 'application/octet-stream',
        headers: { 'content-disposition': 'attachment; filename="test-cases.xlsx"' },
        body: 'export',
      });
    return route.fallback();
  });
  await page.goto(
    `/organizations/${tenantA}/projects/${projectId}/test-cases?requirementId=${requirementId}`,
  );
  await page.getByRole('button', { name: '导出', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Excel', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'XMind', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '导出', exact: true }).click();
  await page.getByRole('button', { name: '导入', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '导入测试用例', exact: true });
  await expect(dialog.getByText('单个文件最大 5 MiB', { exact: true })).toBeVisible();
  const excelTemplate = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '下载 Excel 模板', exact: true }).click();
  expect((await excelTemplate).suggestedFilename()).toBe('test-case-import-template.xlsx');
  const xmindTemplate = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '下载 XMind 模板', exact: true }).click();
  expect((await xmindTemplate).suggestedFilename()).toBe('test-case-import-template.xmind');
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'test-cases.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from('fixture'),
  });
  await expect(dialog.getByText('已选择：test-cases.xlsx', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '开始导入', exact: true }).click();
  await expect(
    dialog.getByText('成功导入 1 条，重复跳过 2 条，校验失败 1 条。', { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByText('业务模块“权限模块”未匹配当前需求。', { exact: false }),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath('test-case-import-result.png'), fullPage: true });
  expect(formats).toEqual(['xlsx']);
});
