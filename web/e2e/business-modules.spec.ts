import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA } from './support/api-fixture.js';
const projectId = '00000000-0000-4000-8000-000000000010';
const requirementId = '00000000-0000-4000-8000-000000000012';
const caseId = '00000000-0000-4000-8000-000000000090';
const moduleId = '00000000-0000-4000-8000-000000000080';
const userId = '00000000-0000-4000-8000-000000000003';

for (const width of [1440, 1024])
  test(`business module CRUD and confirmed AI selection at ${width}px (Mock)`, async ({
    page,
  }, info) => {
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
      if (url.pathname.endsWith('/ai/availability'))
        return json({
          features: [{ feature: 'requirement_analysis', available: true, reason: null }],
        });
      if (url.pathname.endsWith('/business-modules/generate'))
        return json({
          requestId: moduleId,
          version,
          sourceVersion: 0,
          prdVersion: 0,
          names: ['登录模块', '权限模块'],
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
    await page.getByRole('button', { name: 'AI 生成', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '确认业务模块', exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('checkbox', { name: '全选', exact: true })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: '登录模块', exact: true })).toBeChecked();
    const permission = dialog.getByRole('checkbox', { name: '权限模块', exact: true });
    await permission.focus();
    await page.keyboard.press('Space');
    await expect(permission).not.toBeChecked();
    expect(batches).toEqual([['账号模块']]);
    await page.screenshot({
      path: info.outputPath(`modules-confirm-${width}.png`),
      fullPage: true,
    });
    await dialog.getByRole('button', { name: '确认保存（1）', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(batches).toEqual([['账号模块'], ['登录模块']]);
    await expect(page.getByRole('button', { name: '编辑模块 登录模块', exact: true })).toHaveCount(
      1,
    );
    await expect(page.getByRole('button', { name: '删除模块 登录模块', exact: true })).toHaveCount(
      0,
    );
    await page.getByRole('button', { name: '编辑模块 登录模块', exact: true }).click();
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: '删除模块 登录模块', exact: true }).click();
    await expect(page.getByText('暂无业务模块，请手动添加或使用 AI 生成。')).toBeVisible();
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

test('AI creates temporary test cases only after explicit selection (Mock)', async ({ page }) => {
  await mockApi(page, { authenticated: true });
  const requestId = '00000000-0000-4000-8000-000000000091';
  const confirms: unknown[] = [];
  await page.route('**/api/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    const json = (data: unknown) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ code: 0, success: true, message: 'OK', requestId: 'fixture', data }),
      });
    if (url.pathname.endsWith('/test-cases'))
      return json({ items: [], total: 0, pageInfo: { nextCursor: null, hasMore: false } });
    if (url.pathname.endsWith('/test-case-ai-context'))
      return json({
        hasCases: false,
        hasBusinessModules: true,
        latestChangeRevision: 0,
        changeNotice: null,
        capabilities: { initial: true, impactAnalysis: true, incremental: true },
      });
    if (url.pathname.endsWith('/business-modules'))
      return json({
        items: [{ id: moduleId, requirementId, name: '登录模块', version: 0 }],
        version: 0,
      });
    if (url.pathname.endsWith('/test-case-generations') && request.method() === 'POST')
      return json({ requestId, status: 'processing' });
    if (url.pathname.endsWith(`/test-case-ai-requests/${requestId}`))
      return json({
        requestId,
        phase: 'initial',
        status: 'success',
        errorCode: null,
        confirmedAt: null,
        sourceWarnings: [],
        output: {
          proposals: [
            {
              proposalId: 'proposal-login',
              operation: 'add',
              businessModuleId: moduleId,
              reason: '覆盖登录成功与失败场景',
              sourceRefs: [],
              caseDraft: {
                businessModuleId: moduleId,
                title: '登录校验',
                priority: 'P1',
                method: 'manual',
                preconditionMd: null,
                applicabilityMd: null,
                steps: [{ action: '输入有效账号', expected: '成功进入系统' }],
                sourceRefs: [{ kind: 'requirement', id: requirementId, ref: '登录验收标准' }],
              },
            },
          ],
        },
      });
    if (url.pathname.endsWith(`/test-case-generations/${requestId}/confirm`)) {
      confirms.push(request.postDataJSON());
      return json({ requestId, addedCaseIds: [caseId], updatedCaseIds: [], retiredCaseIds: [] });
    }
    return route.fallback();
  });
  await page.goto(
    `/organizations/${tenantA}/projects/${projectId}/test-cases?requirementId=${requirementId}`,
  );
  await page.getByRole('button', { name: 'AI 生成测试用例', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'AI 生成测试用例', exact: true });
  await dialog.getByRole('button', { name: '开始生成', exact: true }).click();
  await expect(dialog.getByText('登录校验', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: '选择建议 登录校验' })).not.toBeChecked();
  expect(confirms).toEqual([]);
  await dialog.getByRole('checkbox', { name: '选择建议 登录校验' }).check();
  await dialog.getByRole('button', { name: '确认选中的建议（1）', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(confirms).toEqual([{ selections: [{ proposalId: 'proposal-login' }] }]);
});

test('AI recovers an unknown request with the same key and shows a failed result before explicit retry (Mock)', async ({
  page,
}) => {
  await mockApi(page, { authenticated: true });
  const failedId = '00000000-0000-4000-8000-000000000093';
  const successId = '00000000-0000-4000-8000-000000000094';
  const keys: (string | undefined)[] = [];
  await page.route('**/api/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    const json = (data: unknown) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ code: 0, success: true, message: 'OK', requestId: 'fixture', data }),
      });
    if (url.pathname.endsWith('/test-cases'))
      return json({ items: [], total: 0, pageInfo: { nextCursor: null, hasMore: false } });
    if (url.pathname.endsWith('/test-case-ai-context'))
      return json({
        hasCases: false,
        hasBusinessModules: true,
        latestChangeRevision: 0,
        changeNotice: null,
        capabilities: { initial: true, impactAnalysis: true, incremental: true },
      });
    if (url.pathname.endsWith('/business-modules'))
      return json({
        items: [{ id: moduleId, requirementId, name: '登录模块', version: 0 }],
        version: 0,
      });
    if (url.pathname.endsWith('/test-case-generations') && request.method() === 'POST') {
      keys.push(request.headers()['idempotency-key']);
      if (keys.length === 1) return route.abort('failed');
      return json({ requestId: keys.length === 2 ? failedId : successId, status: 'processing' });
    }
    if (url.pathname.includes('/test-case-ai-requests/')) {
      const failed = url.pathname.endsWith(failedId);
      return json({
        requestId: failed ? failedId : successId,
        phase: 'initial',
        status: failed ? 'failed' : 'success',
        errorCode: failed ? 'AI_OUTPUT_INVALID' : null,
        confirmedAt: null,
        sourceWarnings: [],
        output: failed ? null : { proposals: [] },
      });
    }
    return route.fallback();
  });
  await page.goto(
    `/organizations/${tenantA}/projects/${projectId}/test-cases?requirementId=${requirementId}`,
  );
  await page.getByRole('button', { name: 'AI 生成测试用例', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'AI 生成测试用例', exact: true });
  await dialog.getByRole('button', { name: '开始生成', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('网络结果尚未确定');
  expect(keys).toHaveLength(1);
  await dialog.getByRole('button', { name: '回查原请求', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('模型返回格式或来源校验未通过');
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
  await dialog.getByRole('button', { name: '重新生成', exact: true }).click();
  await expect(dialog.getByText('本次没有可执行的建议。', { exact: true })).toBeVisible();
  expect(keys).toHaveLength(3);
  expect(keys[2]).not.toBe(keys[0]);
});

for (const width of [1440, 1024])
  test(`AI increment report and change notice at ${width}px (Mock)`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await mockApi(page, { authenticated: true });
    const impactRequestId = '00000000-0000-4000-8000-000000000092';
    const incrementRequestId = '00000000-0000-4000-8000-000000000093';
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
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
      if (url.pathname.endsWith('/test-cases'))
        return json({
          items: [
            {
              id: caseId,
              code: 'FLOW-TC-1',
              projectId,
              requirementId,
              title: '已有登录用例',
              businessModule: { id: moduleId, name: '登录模块' },
              assignee: null,
              priority: 'P1',
              method: 'manual',
              state: 'active',
              executionStatus: 'pending',
              version: 1,
              createdBy: { id: userId, displayName: '林沐' },
              createdAt: '2026-11-13T06:00:00.000Z',
              updatedAt: '2026-11-13T06:00:00.000Z',
            },
          ],
          total: 1,
          pageInfo: { nextCursor: null, hasMore: false },
        });
      if (url.pathname.endsWith('/test-case-ai-context'))
        return json({
          hasCases: true,
          hasBusinessModules: true,
          latestChangeRevision: 2,
          changeNotice: {
            revision: 2,
            changes: [
              {
                sourceKind: 'requirement',
                sourceName: null,
                action: 'update',
                changedFields: ['title', 'descriptionMd'],
                createdAt: '2026-11-13T06:30:00.000Z',
              },
              {
                sourceKind: 'prd',
                sourceName: '登录 PRD',
                action: 'replace',
                changedFields: ['content'],
                createdAt: '2026-11-13T06:31:00.000Z',
              },
            ],
          },
          capabilities: { initial: true, impactAnalysis: true, incremental: true },
        });
      if (url.pathname.endsWith('/business-modules'))
        return json({
          items: [{ id: moduleId, requirementId, name: '登录模块', version: 0 }],
          version: 0,
        });
      if (url.pathname.endsWith('/test-case-impact-analyses') && request.method() === 'POST')
        return json({ requestId: impactRequestId, status: 'processing' });
      if (url.pathname.endsWith('/test-case-generations') && request.method() === 'POST')
        return json({ requestId: incrementRequestId, status: 'processing' });
      if (url.pathname.endsWith(`/test-case-ai-requests/${impactRequestId}`))
        return json({
          requestId: impactRequestId,
          phase: 'impact_analysis',
          status: 'success',
          errorCode: null,
          confirmedAt: null,
          sourceWarnings: [],
          analysis: {
            summary: '登录 PRD 更新后，需复核登录异常分支。',
            changedSources: [
              { kind: 'prd', id: 'prd-login', name: '登录 PRD', location: '第 2 节' },
            ],
            moduleImpacts: [
              {
                businessModuleId: moduleId,
                reason: '登录凭据校验规则有变化。',
                sourceRefs: [
                  { kind: 'prd', id: 'prd-login', name: '登录 PRD', location: '第 2 节' },
                ],
              },
            ],
            caseIssues: [
              {
                targetCaseId: caseId,
                suggestedOperation: 'update',
                reason: '已有用例未覆盖错误凭据。',
                sourceRefs: [
                  { kind: 'prd', id: 'prd-login', name: '登录 PRD', location: '第 2 节' },
                ],
              },
            ],
            questions: [],
          },
        });
      if (url.pathname.endsWith(`/test-case-ai-requests/${incrementRequestId}`))
        return json({
          requestId: incrementRequestId,
          phase: 'incremental',
          status: 'success',
          errorCode: null,
          confirmedAt: null,
          sourceWarnings: [],
          output: {
            proposals: [
              {
                proposalId: 'proposal-update-login',
                operation: 'update',
                businessModuleId: moduleId,
                targetCaseId: caseId,
                reason: '补充错误凭据校验。',
                sourceRefs: [
                  { kind: 'prd', id: 'prd-login', name: '登录 PRD', location: '第 2 节' },
                ],
                beforeCase: {
                  businessModuleId: moduleId,
                  title: '已有登录用例',
                  priority: 'P1',
                  method: 'manual',
                  preconditionMd: null,
                  steps: [{ action: '输入有效账号', expected: '登录成功' }],
                  sourceRefs: [],
                  applicabilityMd: null,
                },
                caseDraft: {
                  businessModuleId: moduleId,
                  title: '登录校验覆盖错误凭据',
                  priority: 'P1',
                  method: 'manual',
                  preconditionMd: null,
                  steps: [{ action: '输入错误凭据', expected: '提示登录失败' }],
                  sourceRefs: [],
                  applicabilityMd: null,
                },
              },
            ],
          },
        });
      return route.fallback();
    });
    await page.goto(
      `/organizations/${tenantA}/projects/${projectId}/test-cases?requirementId=${requirementId}`,
    );
    await expect(page.getByText('需求内容有更新', { exact: true })).toBeVisible();
    await expect(page.getByText(/需求名称、需求概述/)).toBeVisible();
    await expect(page.getByText('更新于', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'AI 增量分析', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'AI 增量分析', exact: true });
    await dialog.getByRole('button', { name: '开始分析', exact: true }).click();
    await expect(dialog.getByText('影响分析结果', { exact: true })).toBeVisible();
    await expect(dialog.getByText('登录凭据校验规则有变化。', { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath(`ai-impact-${width}.png`), fullPage: true });
    await dialog.getByRole('button', { name: '确认并生成建议', exact: true }).click();
    await expect(dialog.getByText('登录校验覆盖错误凭据', { exact: true })).toBeVisible();
    await expect(
      dialog.getByRole('checkbox', { name: '选择建议 登录校验覆盖错误凭据' }),
    ).not.toBeChecked();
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
    if (url.pathname.endsWith('/test-case-ai-context'))
      return json({
        hasCases: false,
        hasBusinessModules: true,
        latestChangeRevision: 0,
        changeNotice: null,
        capabilities: { initial: true, impactAnalysis: true, incremental: true },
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
