import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA, fixtureIterationId } from './support/api-fixture.js';
const project = '00000000-0000-4000-8000-000000000010';
test('new task searches references and fills the editor without losing creation fields (Mock API)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await mockApi(page, { authenticated: true });
  await page.goto(`/organizations/${tenantA}/projects/${project}/tasks`);
  await page.getByRole('button', { name: '新建任务', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新建任务', exact: true });
  await dialog.getByLabel('标题', { exact: true }).fill('搜索选择创建任务');
  await expect(dialog.getByText('新建任务', { exact: true })).toHaveClass(/sr-only/);
  await expect(dialog.getByText('任务详情', { exact: true })).toHaveCount(0);
  const geometry = z
    .object({
      width: z.number(),
      editorWidth: z.number(),
      editorHeight: z.number(),
      available: z.number(),
    })
    .parse(
      await page.evaluate(`(() => {
    const element = document.querySelector('[role="dialog"]');
    const editor = element?.querySelector('.w-md-editor');
    const footer = element?.querySelector('footer');
    const header = element?.querySelector('[data-slot=dialog-header]');
    if (!element || !editor || !footer || !header) throw new Error('Missing create dialog regions');
    return {width: element.clientWidth, editorWidth: editor.clientWidth, editorHeight: editor.clientHeight, available: footer.getBoundingClientRect().top - header.getBoundingClientRect().bottom};
  })()`),
    );
  expect(Math.abs(geometry.editorWidth - geometry.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(geometry.editorHeight - geometry.available)).toBeLessThanOrEqual(2);
  await dialog.getByLabel('任务描述', { exact: true }).fill('保留描述、负责人和排期');
  await dialog.getByLabel('截止日期', { exact: true }).fill('2026-11-27');
  await dialog.getByLabel('计划工时', { exact: true }).fill('3.5');
  await dialog.getByRole('combobox', { name: '负责人', exact: true }).click();
  await page.getByRole('option', { name: '林沐', exact: true }).click();
  await dialog.getByRole('combobox', { name: '所属迭代', exact: true }).click();
  const iterationSearch = page.waitForRequest(
    (r) =>
      new URL(r.url()).pathname.endsWith('/iterations') &&
      new URL(r.url()).searchParams.get('q') === 'FLOW-I',
  );
  await page.getByLabel('所属迭代搜索', { exact: true }).fill('FLOW-I');
  const iterationRequest = await iterationSearch;
  expect(new URL(iterationRequest.url()).searchParams.get('limit')).toBe('10');
  await page.getByRole('option', { name: '迭代一', exact: true }).click();
  await dialog.getByRole('combobox', { name: '关联需求', exact: true }).click();
  const requirementSearch = page.waitForRequest(
    (r) =>
      new URL(r.url()).pathname.endsWith('/requirements') &&
      new URL(r.url()).searchParams.get('q') === '登录',
  );
  await page.getByLabel('关联需求搜索', { exact: true }).fill('登录');
  expect(new URL((await requirementSearch).url()).searchParams.get('limit')).toBe('10');
  await page.getByRole('option').filter({ hasText: 'FLOW-R-1' }).click();
  await expect(dialog.getByRole('combobox', { name: '所属迭代', exact: true })).toBeDisabled();
  await dialog.getByRole('combobox', { name: '关联需求', exact: true }).click();
  await page.getByRole('button', { name: '清空', exact: true }).click();
  await expect(dialog.getByRole('combobox', { name: '所属迭代', exact: true })).toBeEnabled();
  const created = page.waitForRequest(
    (r) => r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/tasks'),
  );
  await dialog.getByRole('button', { name: '创建任务', exact: true }).click();
  const request = await created;
  const body: unknown = request.postDataJSON();
  expect(body).toMatchObject({
    title: '搜索选择创建任务',
    descriptionMd: '保留描述、负责人和排期',
    iterationId: fixtureIterationId,
    assigneeId: '00000000-0000-4000-8000-000000000003',
    dueDate: '2026-11-27',
    estimateHours: '3.5',
    requirementId: null,
  });
  expect(request.headers()['idempotency-key']).toBeTruthy();
  await expect(dialog).toHaveCount(0);
});
