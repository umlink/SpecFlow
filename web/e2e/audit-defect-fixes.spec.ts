import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const defectId = '00000000-0000-4000-8000-000000000085';
const actor = { id: '00000000-0000-4000-8000-000000000003', displayName: '林沐' };
const envelope = (data: unknown) => ({
  code: 0,
  data,
  message: 'OK',
  success: true,
  requestId: 'fix-regression',
});
function fitsWidth(element: unknown) {
  return (
    typeof element === 'object' &&
    element !== null &&
    'scrollWidth' in element &&
    typeof element.scrollWidth === 'number' &&
    'clientWidth' in element &&
    typeof element.clientWidth === 'number' &&
    element.scrollWidth <= element.clientWidth
  );
}
async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.getByRole('button', { name: /星河研发团队/ }).click();
  await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
}

for (const width of [1440, 1280, 1024]) {
  test(`lost defect-create response recovers a single object at ${width}px (Mock)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page);
    const requests: Array<{ key: string | undefined; body: unknown }> = [];
    const persisted = new Set<string>();
    const defect = {
      id: defectId,
      code: 'FLOW-D-1',
      projectId,
      title: '响应丢失后的缺陷',
      status: 'reported',
      resolution: null,
      severity: 'medium',
      scene: 'online',
      category: 'FUNCTIONAL',
      priority: 'P2',
      reporter: actor,
      assignee: null,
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
      resolutionReasonMd: null,
      sourceObservedMd: null,
      latestFix: null,
      startedAt: null,
      fixedAt: null,
      closedAt: null,
    };
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/defects')) {
        if (request.method() === 'POST') {
          const body: unknown = request.postDataJSON();
          const key = request.headers()['idempotency-key'];
          if (!key) throw new Error('Missing idempotency key');
          z.object({ title: z.literal(defect.title), scene: z.literal('online') }).parse(body);
          requests.push({ key, body });
          persisted.add(key);
          if (requests.length === 1) return route.abort('failed');
          return route.fulfill({ json: envelope(defect) });
        }
        return route.fulfill({
          json: envelope({ items: [], total: 0, pageInfo: { nextCursor: null, hasMore: false } }),
        });
      }
      if (path.endsWith(`/defects/${defectId}`)) return route.fulfill({ json: envelope(defect) });
      if (path.endsWith(`/defects/${defectId}/history`))
        return route.fulfill({ json: envelope({ items: [], nextCursor: null }) });
      return route.fallback();
    });
    await login(page);
    await page.goto(`/organizations/${tenantA}/projects/${projectId}/defects`);
    await page.getByRole('button', { name: '新建缺陷', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '新建缺陷', exact: true });
    await expect(dialog.getByRole('button', { name: '缺陷场景', exact: true })).toContainText(
      '线下',
    );
    await dialog.getByRole('button', { name: '缺陷场景', exact: true }).click();
    await page.getByRole('menuitemradio', { name: '线上', exact: true }).click();
    if (await page.getByRole('menu').count()) await page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: '缺陷类型', exact: true }).click();
    await page.getByRole('menuitemradio', { name: '功能异常', exact: true }).click();
    await dialog.getByLabel('标题', { exact: true }).fill(defect.title);
    await dialog.getByRole('combobox', { name: '关联需求', exact: true }).click();
    await page.getByRole('option', { name: '统一登录体验', exact: true }).click();
    await expect
      .poll(async () => (await dialog.boundingBox())?.width)
      .toBeCloseTo(Math.min(960, width * 0.9), 0);
    await dialog.getByRole('button', { name: '全屏查看', exact: true }).click();
    await expect(dialog.getByRole('button', { name: '退出全屏', exact: true })).toBeVisible();
    await expect.poll(async () => (await dialog.boundingBox())?.width).toBeCloseTo(width - 32, 0);
    await page.keyboard.press('Escape');
    await expect(dialog.getByRole('button', { name: '全屏查看', exact: true })).toBeVisible();
    await expect
      .poll(async () => (await dialog.boundingBox())?.width)
      .toBeCloseTo(Math.min(960, width * 0.9), 0);
    await expect(dialog.getByLabel('标题', { exact: true })).toHaveValue(defect.title);
    const footer = dialog.getByRole('button', { name: '提交缺陷', exact: true });
    const footerBefore = await footer.boundingBox();
    const environmentHeading = dialog.getByRole('heading', { name: '4. 环境信息', level: 3 });
    await environmentHeading.scrollIntoViewIfNeeded();
    await expect(environmentHeading).toBeVisible();
    expect((await footer.boundingBox())?.y).toBeCloseTo(footerBefore?.y ?? 0, 0);
    await dialog.getByRole('button', { name: '提交缺陷', exact: true }).click();
    await expect(dialog.getByText(/请重试原提交确认结果/)).toBeVisible();
    await expect(dialog.getByLabel('标题', { exact: true })).toBeDisabled();
    expect(await dialog.evaluate(fitsWidth)).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`defect-retry-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await dialog.getByRole('button', { name: '重试原提交', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`defectId=${defectId}`));
    const detail = page.getByRole('dialog', { name: '缺陷详情', exact: true });
    await expect(detail).toBeVisible();
    await expect(detail.getByRole('heading', { name: defect.title, exact: true })).toBeVisible();
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
    expect(persisted.size).toBe(1);
  });
}
