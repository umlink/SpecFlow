import { z } from 'zod';
import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';
const projectId = '00000000-0000-4000-8000-000000000010';
for (const width of [1440, 1280, 1024])
  test(`shared tables and quick updates at ${width}px (Mock)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const state = await mockApi(page);
    await page.goto('/login');
    await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
    await page.getByLabel('密码', { exact: true }).fill('correct-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: /星河研发团队/ }).click();
    await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
    const root = `/organizations/${tenantA}/projects/${projectId}`;
    await page.goto(`${root}/requirements`);
    await expect(page.getByRole('table', { name: '需求列表', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '修改需求 FLOW-R-1 的优先级' }).click();
    let dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /修改需求|修改缺陷/ }).click();
    await page.getByRole('menuitemradio', { name: 'P0 紧急', exact: true }).click();
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: '修改需求 FLOW-R-1 的优先级' })).toContainText(
      'P0',
    );
    await page.getByRole('button', { name: '修改需求 FLOW-R-1 的负责人' }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /修改需求|修改缺陷/ }).click();
    await page.getByRole('menuitemradio', { name: '未分配', exact: true }).click();
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: '修改需求 FLOW-R-1 的负责人' })).toHaveText(
      '未分配',
    );
    await page.goto(`${root}/iterations`);
    await expect(page.getByRole('table', { name: '迭代表格', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '修改迭代 FLOW-I-1 的名称' }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox').fill('行内调整迭代名称');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(state.iterationName).toBe('行内调整迭代名称');
    await expect(page.getByRole('button', { name: '打开迭代 行内调整迭代名称' })).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath(`iterations-${width}.png`),
      animations: 'disabled',
    });
    const defectId = '00000000-0000-4000-8000-000000000099';
    const actor = { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' };
    const defect = {
      id: defectId,
      code: 'FLOW-D-1',
      projectId,
      title: '表格中的缺陷',
      status: 'reported',
      resolution: null,
      severity: 'medium',
      scene: 'offline',
      priority: 'P2',
      reporter: actor,
      assignee: actor,
      requirement: null,
      iteration: null,
      requirementSnapshot: null,
      iterationSnapshot: null,
      source: null,
      relatedTaskId: null,
      version: 0,
      createdBy: actor,
      createdAt: '2026-11-03T00:00:00Z',
      updatedAt: '2026-11-03T00:00:00Z',
      descriptionMd: null,
      expectedMd: null,
      actualMd: null,
      reproStepsMd: null,
      environmentMd: null,
      resolutionReasonMd: null,
      sourceObservedMd: null,
      latestFix: null,
      startedAt: null,
      fixedAt: null,
      closedAt: null,
    };
    await page.route('**/api/tenants/*/projects/*/defects**', async (route) => {
      const request = route.request();
      if (request.method() === 'PATCH') {
        const body: unknown = request.postDataJSON();
        const parsed = z
          .object({
            version: z.number(),
            priority: z.string().optional(),
            severity: z.string().optional(),
          })
          .parse(body);
        expect(parsed.version).toBe(defect.version);
        if (parsed.priority) defect.priority = parsed.priority;
        if (parsed.severity) defect.severity = parsed.severity;
        defect.version++;
        return route.fulfill({
          json: { code: 0, data: defect, message: 'OK', success: true, requestId: 'table-patch' },
        });
      }
      return route.fulfill({
        json: {
          code: 0,
          data: { items: [defect], total: 1, pageInfo: { hasMore: false, nextCursor: null } },
          message: 'OK',
          success: true,
          requestId: 'table-list',
        },
      });
    });
    await page.goto(`${root}/defects`);
    await expect(page.getByRole('table', { name: '缺陷表格', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '修改缺陷 FLOW-D-1 的优先级' }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /修改需求|修改缺陷/ }).click();
    await page.getByRole('menuitemradio', { name: 'P1', exact: true }).click();
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: '修改缺陷 FLOW-D-1 的优先级' })).toHaveText(
      'P1 高',
    );
    await page.getByRole('button', { name: '修改缺陷 FLOW-D-1 的严重程度' }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /修改需求|修改缺陷/ }).click();
    await page.getByRole('menuitemradio', { name: '高', exact: true }).click();
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(defect.version).toBe(2);
    await expect(page.getByRole('button', { name: '修改缺陷 FLOW-D-1 的严重程度' })).toHaveText(
      '高',
    );
    await page.screenshot({
      path: test.info().outputPath(`defects-${width}.png`),
      animations: 'disabled',
    });
    await page.goto(`${root}`);
    for (const name of ['阻塞任务列表表格', '逾期任务列表表格'])
      await expect(page.getByRole('table', { name, exact: true })).toBeVisible();
    expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`overview-${width}.png`),
      animations: 'disabled',
      fullPage: true,
    });
  });
