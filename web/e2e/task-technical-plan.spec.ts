import { expect, test } from '@playwright/test';
import { fixtureTaskId, mockApi, tenantA } from './support/api-fixture.js';
const projectId = '00000000-0000-4000-8000-000000000010';
test('task edits one Markdown, keeps drafts on conflict and reads the saved plan (Mock API)', async ({
  page,
}) => {
  await mockApi(page, { authenticated: true });
  let bodyMd: string | null = null,
    revision = 0,
    conflict = true;
  const submissions: unknown[] = [];
  await page.route('**/api/**/technical-plan', async (route) => {
    const data = {
      taskId: fixtureTaskId,
      taskVersion: revision,
      contextHash: 'a'.repeat(64),
      bodyMd,
      status: bodyMd ? 'ready' : 'missing',
      revision,
      updatedAt: bodyMd ? '2026-11-10T00:00:00Z' : null,
      updatedBy: null,
    };
    if (route.request().method() === 'POST') {
      const payload: unknown = route.request().postDataJSON();
      submissions.push(payload);
      if (conflict)
        return route.fulfill({
          status: 409,
          json: {
            success: false,
            code: 1007,
            data: null,
            message: 'Conflict',
            requestId: 'plan-conflict',
          },
        });
      if (
        !payload ||
        typeof payload !== 'object' ||
        !('bodyMd' in payload) ||
        typeof payload.bodyMd !== 'string'
      )
        throw Error('Missing Markdown');
      bodyMd = payload.bodyMd;
      revision++;
      return route.fulfill({
        json: {
          code: 0,
          success: true,
          message: 'OK',
          requestId: 'plan-save',
          data: {
            ...data,
            bodyMd,
            revision,
            taskVersion: revision,
            status: 'ready',
            updatedAt: '2026-11-10T00:00:00Z',
          },
        },
      });
    }
    return route.fulfill({
      json: { code: 0, success: true, message: 'OK', requestId: 'plan-read', data },
    });
  });
  await page.goto(
    `/organizations/${tenantA}/projects/${projectId}/tasks?taskId=${fixtureTaskId}&taskProjectId=${projectId}`,
  );
  await page.getByRole('tab', { name: '技术方案', exact: true }).click();
  await page.getByRole('button', { name: '编写方案', exact: true }).click();
  const editor = page.getByLabel('技术方案正文', { exact: true });
  await editor.fill('实现时复用现有组件，保存后验证冲突提示。');
  await page.getByRole('button', { name: '保存方案', exact: true }).click();
  await expect(page.getByText(/草稿已保留/)).toBeVisible();
  await expect(editor).toHaveText('实现时复用现有组件，保存后验证冲突提示。');
  expect(submissions[0]).toEqual({
    bodyMd: expect.any(String),
    version: 0,
    contextHash: 'a'.repeat(64),
  });
  conflict = false;
  await page.getByRole('button', { name: '保存方案', exact: true }).click();
  await expect(page.getByText('可执行', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '编辑方案', exact: true })).toBeVisible();
  await expect(page.getByLabel('技术方案正文', { exact: true })).toHaveCount(0);
  await expect(
    page.getByText('实现时复用现有组件，保存后验证冲突提示。', { exact: true }),
  ).toBeVisible();
});
