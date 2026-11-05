import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
const requirementId = '00000000-0000-4000-8000-000000000012';
const runId = '00000000-0000-4000-8000-000000000082';
const itemId = '00000000-0000-4000-8000-000000000083';
const caseId = '00000000-0000-4000-8000-000000000084';
const defectId = '00000000-0000-4000-8000-000000000085';
const stepId = '00000000-0000-4000-8000-000000000086';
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
  test(`manual failed-step selection and retained history at ${width}px (Mock)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page);
    let reported = false,
      finished = false;
    let submitted: unknown;
    const evidenceRef = 'https://example.test/logs/' + 'evidence-'.repeat(25);
    const summary = () => ({
      id: runId,
      projectId,
      requirementId,
      basisId: null,
      channel: 'human',
      origin: 'web',
      ownerId: actor.id,
      status: finished ? 'finished' : 'running',
      version: finished ? 2 : 1,
      context: { environmentId: 'Chrome 预发布' },
      itemCount: 1,
      iterationId: null,
      iterationName: null,
      createdAt: '2026-11-03T00:00:00Z',
      startedAt: '2026-11-03T00:00:00Z',
      finishedAt: finished ? '2026-11-03T01:00:00Z' : null,
    });
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      const json = (data: unknown) => route.fulfill({ json: envelope(data) });
      if (path.endsWith('/test-cases'))
        return json({ items: [], total: 0, pageInfo: { hasMore: false, nextCursor: null } });
      if (path.endsWith('/test-runs'))
        return json({
          items: [summary()],
          total: 1,
          pageInfo: { hasMore: false, nextCursor: null },
        });
      if (path.endsWith(`/test-runs/${runId}`))
        return json({
          ...summary(),
          validity: 'current',
          resultCounts: reported ? { failed: 1 } : { not_run: 1 },
          items: [
            {
              id: itemId,
              caseId,
              caseCode: 'FLOW-C-1',
              caseTitle: '保存场景',
              caseVersion: 0,
              clarityRevision: 0,
              steps: [{ stepId, action: '提交保存表单', expected: '页面显示保存成功提示' }],
              status: reported ? 'failed' : 'not_run',
              version: reported ? 1 : 0,
              observedMd: reported ? '**实际观察**：没有成功提示' : null,
              failedStepId: reported ? stepId : null,
              evidence: reported ? { refs: [evidenceRef], notesMd: '服务端保留的证据备注' } : null,
              startedAt: null,
              finishedAt: null,
              outdated: false,
            },
          ],
        });
      if (path.endsWith(`/items/${itemId}/human-result`)) {
        submitted = route.request().postDataJSON();
        expect(submitted).toMatchObject({
          status: 'failed',
          failedStepId: stepId,
          observedMd: '**实际观察**：没有成功提示',
        });
        reported = true;
        return json({ status: 'failed', version: 1 });
      }
      if (path.endsWith(`/test-runs/${runId}/finish`)) {
        finished = true;
        return json({ status: 'finished', version: 2 });
      }
      return route.fallback();
    });
    await login(page);
    const path = `/organizations/${tenantA}/projects/${projectId}/test-cases?tab=runs`;
    await page.goto(path);
    await page.getByRole('button', { name: /人工 · 1 条用例/ }).click();
    const sheet = page.getByRole('dialog', { name: '人工测试批次' });
    await expect(sheet.getByText('预期：页面显示保存成功提示')).toBeVisible();
    await sheet.getByLabel('保存场景 实际观察').fill('**实际观察**：没有成功提示');
    await sheet.getByLabel('证据引用', { exact: true }).fill(evidenceRef);
    await sheet.getByRole('button', { name: '失败步骤（标记失败时必选）' }).click();
    await page.getByRole('menuitemradio', { name: '步骤 1：提交保存表单' }).click();
    await sheet.getByRole('button', { name: '失败', exact: true }).click();
    await expect.poll(() => submitted).not.toBeUndefined();
    await expect(sheet.getByText('失败步骤：步骤 1')).toBeVisible();
    await expect(sheet.getByText('服务端保留的证据备注')).toBeVisible();
    await sheet.getByRole('button', { name: '结束批次' }).click();
    await expect(sheet.getByText('finished', { exact: true })).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: /人工 · 1 条用例/ }).click();
    await expect(sheet.getByRole('region', { name: '已提交的实际观察' })).toContainText(
      '没有成功提示',
    );
    await expect(sheet.getByRole('link', { name: evidenceRef })).toBeVisible();
    await expect(sheet.getByRole('textbox')).toHaveCount(0);
    expect(await sheet.evaluate(fitsWidth)).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`failed-history-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
  });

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
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/defects')) {
        if (request.method() === 'POST') {
          const body: unknown = request.postDataJSON();
          const key = request.headers()['idempotency-key'];
          if (!key) throw new Error('Missing idempotency key');
          z.object({ title: z.literal(defect.title) }).parse(body);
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
    await dialog.getByLabel('标题', { exact: true }).fill(defect.title);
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
    await expect(page).toHaveURL(new RegExp(`/defects/${defectId}$`));
    await expect(page.getByRole('heading', { name: defect.title, exact: true })).toBeVisible();
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
    expect(persisted.size).toBe(1);
  });
}
