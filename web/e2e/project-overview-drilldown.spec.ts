import { expect, test } from '@playwright/test';
import { mockApi, tenantA, fixtureTaskId } from './support/api-fixture.js';
const projectId = '00000000-0000-4000-8000-000000000010';
const memberId = '00000000-0000-4000-8000-000000000003';
const base = '/organizations/' + tenantA + '/projects/' + projectId;
for (const width of [1440, 1280, 1024]) {
  test(
    'overview task and member drilldown keeps URL scope at ' + width + 'px (Mock API)',
    async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      await mockApi(page, { authenticated: true });
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const origin = base + '?source=overview';
      await page.goto(origin);
      await expect(page.getByRole('region', { name: '项目统计' })).toBeVisible();
      await page.getByRole('link', { name: '查看林沐的全部任务' }).click();
      await expect(page).toHaveURL(base + '/tasks?assignee=' + memberId);
      await page.goBack();
      await expect(page).toHaveURL(origin);
      const link = page
        .getByRole('region', { name: '阻塞任务列表', exact: true })
        .getByRole('link', { name: /FLOW-T-1/ });
      await link.focus();
      await link.press('Enter');
      await expect(page).toHaveURL(
        base + '?source=overview&taskId=' + fixtureTaskId + '&taskProjectId=' + projectId,
      );
      await expect(
        page.getByRole('button', { name: '实现登录表单校验', exact: true }),
      ).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(origin);
      await expect(page.getByRole('region', { name: '项目统计' })).toBeVisible();
      await page.getByRole('checkbox', { name: '仅看我的' }).click();
      await expect(page).toHaveURL(/assignee=me/);
      await expect(page.getByRole('checkbox', { name: '仅看我的' })).toBeChecked();
      await page.getByRole('checkbox', { name: '仅看我的' }).click();
      await expect(page).toHaveURL(origin);
      await expect(page.getByRole('checkbox', { name: '仅看我的' })).not.toBeChecked();
      expect(errors).toEqual([]);
    },
  );
}
