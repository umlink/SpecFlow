import { expect, test } from '@playwright/test';
import { mockApi, tenantA } from './support/api-fixture.js';
const features = ['breakdown', 'weekly_report', 'risk_advice', 'requirement_analysis'] as const;
const labels = ['需求拆解', '项目周报', '风险建议', '需求分析'];
const variables = ['requirement', 'project', 'risk', 'question'];
for (const width of [1440, 1280, 1024]) {
  test(`virtual templates keep drafts separate from configuration at ${width}px (Mock API)`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await mockApi(page, { role: 'admin' });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const writes: { promptTemplate?: string | null }[] = [];
    const previews: string[] = [];
    const versions = new Map<string, number>();
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const json = (data: unknown) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            code: 0,
            data,
            success: true,
            message: 'OK',
            requestId: 'virtual-preview-fixture',
          }),
        });
      if (path.endsWith('/ai/availability'))
        return json({
          features: features.map((feature) => ({
            feature,
            available: false,
            reason: 'AI_DISABLED',
          })),
        });
      if (path.endsWith('/ai/providers'))
        return json({ items: [], total: 0, offset: 0, limit: 100 });
      const match = /\/ai\/features\/([^/]+)(?:\/(template|preview))?$/.exec(path);
      if (!match) return route.fallback();
      const feature = match[1] ?? '';
      const index = features.findIndex((item) => item === feature);
      const builtIn = `内置 ${labels[index]} {{${variables[index]}}}`;
      if (match[2] === 'template')
        return json({
          feature,
          builtInTemplate: builtIn,
          effectiveTemplate: builtIn,
          variables: [variables[index]],
          readOnlyConstraints: '当前组织授权与固定输出协议不可覆盖，禁止自动执行。',
          isCustom: false,
        });
      if (match[2] === 'preview') {
        const payload: unknown = request.postDataJSON();
        const { z } = await import('zod');
        const body = z.object({ promptTemplate: z.string() }).parse(payload);
        previews.push(body.promptTemplate);
        return json({
          preview:
            body.promptTemplate.replace(/\{\{[a-z_]+\}\}/g, '虚拟业务资料') +
            '\n<img src="x" onerror="alert(1)">',
          usesVirtualData: true,
          callsProvider: false,
        });
      }
      if (request.method() === 'PATCH') {
        const { z } = await import('zod');
        writes.push(
          z
            .object({ promptTemplate: z.string().nullable().optional() })
            .parse(request.postDataJSON() as unknown),
        );
        versions.set(feature, (versions.get(feature) ?? 0) + 1);
      }
      return json({
        feature,
        enabled: false,
        providerId: null,
        model: null,
        temperature: null,
        contextTokens: 64000,
        maxOutputTokens: 4096,
        promptTemplate: null,
        version: versions.get(feature) ?? 0,
        isCustom: false,
      });
    });
    await page.goto('/login');
    await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
    await page.getByLabel('密码', { exact: true }).fill('correct-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: /星河研发团队/ }).click();
    await page.waitForURL(`**/organizations/${tenantA}/**`);
    await page.goto(`/organizations/${tenantA}/ai?tab=features`);
    for (let index = 0; index < features.length; index++) {
      const card = page.getByRole('region', { name: `${labels[index]}配置` });
      const prompt = `尚未保存的 ${labels[index]} {{${variables[index]}}}`;
      await card.getByLabel('业务提示词', { exact: true }).fill(prompt);
      await card.getByRole('button', { name: '虚拟预览', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: `${labels[index]} · 提示词虚拟预览` });
      await expect(
        dialog.getByText(`尚未保存的 ${labels[index]} 虚拟业务资料`, { exact: false }),
      ).toBeVisible();
      await expect(dialog.locator('img')).toHaveCount(0);
      expect(writes).toHaveLength(0);
      expect(previews[index]).toBe(prompt);
      if (index === 0) await expect(dialog).toHaveCSS('opacity', '1');
      if (index === 0)
        await page.screenshot({ path: testInfo.outputPath(`virtual-template-${width}.png`) });
      await dialog.getByRole('button', { name: '关闭预览' }).click();
      await expect(card.getByLabel('业务提示词', { exact: true })).toHaveValue(prompt);
    }
    await page.getByRole('tab', { name: '提供商', exact: true }).click();
    const leave = page.getByRole('dialog', { name: '放弃未保存的修改？' });
    await expect(leave).toBeVisible();
    await leave.getByRole('button', { name: '继续编辑', exact: true }).click();
    const card = page.getByRole('region', { name: '需求拆解配置' });
    await card.getByRole('button', { name: '恢复默认' }).click();
    expect(writes).toHaveLength(0);
    await card.getByRole('button', { name: '保存提示词' }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]?.promptTemplate).toBeNull();
    await expect(card.getByRole('button', { name: '保存提示词' })).toBeDisabled();
    expect(errors).toEqual([]);
  });
}
