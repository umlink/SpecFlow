import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010';
for (const width of [1440, 1280, 1024]) {
  test(`criteria create, read, conflict preservation, leave guard and clear at ${width}px (Mock)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const state = await mockApi(page);
    await page.goto('/login');
    await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
    await page.getByLabel('密码', { exact: true }).fill('correct-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: /星河研发团队/ }).click();
    await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
    await page.goto(`/organizations/${tenantA}/projects/${projectId}/requirements`);
    await page.getByRole('button', { name: '新建需求', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '新建需求' });
    await dialog.getByLabel('标题', { exact: true }).fill('验收标准功能验证');
    await dialog.getByLabel('需求描述', { exact: true }).fill('独立的业务说明');
    await dialog
      .getByLabel('需求验收标准', { exact: true })
      .fill('- 合法输入可以登录\n- 非法输入提示原因');
    const create = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/requirements'),
    );
    await dialog.getByRole('button', { name: '创建需求', exact: true }).click();
    expect((await create).postDataJSON()).toMatchObject({
      descriptionMd: '独立的业务说明',
      acceptanceCriteriaMd: '- 合法输入可以登录\n- 非法输入提示原因',
    });
    await expect(page.getByRole('heading', { name: '验收标准功能验证' })).toBeVisible();
    await expect(page.getByText('合法输入可以登录', { exact: true })).toBeVisible();
    await expect(page.getByText('独立的业务说明', { exact: true })).toBeVisible();
    await page.getByText('合法输入可以登录', { exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({
      path: test.info().outputPath(`criteria-read-${width}.png`),
      fullPage: true,
    });

    await page.getByRole('button', { name: '编辑需求', exact: true }).click();
    await page.getByLabel('需求验收标准', { exact: true }).fill('- 我的未保存标准');
    // Simulate a competing backend edit; the real version/rollback path is covered in MySQL.
    state.requirementVersion++;
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByText('需求已被他人更新，请刷新页面后重试。')).toBeVisible();
    await expect(page.getByLabel('需求验收标准', { exact: true })).toHaveValue('- 我的未保存标准');
    await page
      .getByRole('navigation', { name: '面包屑' })
      .getByRole('link', { name: '需求', exact: true })
      .click();
    await expect(page.getByRole('dialog', { name: '放弃未保存的修改？' })).toBeVisible();
    await page.getByRole('button', { name: '继续编辑', exact: true }).click();
    await expect(page.getByLabel('需求验收标准', { exact: true })).toHaveValue('- 我的未保存标准');
    await page.getByRole('button', { name: '取消编辑', exact: true }).click();
    await page.reload();
    await page.getByRole('button', { name: '编辑需求', exact: true }).click();
    await page.getByLabel('需求验收标准', { exact: true }).fill('');
    const cleared = page.waitForRequest(
      (request) => request.method() === 'PATCH' && request.url().includes('/requirements/'),
    );
    await page.getByRole('button', { name: '保存', exact: true }).click();
    expect((await cleared).postDataJSON()).toMatchObject({
      acceptanceCriteriaMd: null,
      version: 1,
    });
    await expect(page.getByText('暂未填写验收标准。', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText('暂未填写验收标准。', { exact: true })).toBeVisible();
    await expect(page.getByText('独立的业务说明', { exact: true })).toBeVisible();
  });
}
