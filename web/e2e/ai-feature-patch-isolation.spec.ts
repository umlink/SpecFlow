import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { mockApi, tenantA } from './support/api-fixture.js';
const providerId = '00000000-0000-4000-8000-000000000099';
for (const width of [1440, 1280, 1024]) {
  test(`ability budgets save independently with prompt maintenance at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1100 });
    await mockApi(page, { role: 'admin' });
    const writes: Record<string, unknown>[] = [];
    const configs = new Map<
      string,
      {
        version: number;
        temperature: number | null;
        promptTemplate: string | null;
        contextTokens: number | null;
        maxOutputTokens: number;
        model: string | null;
      }
    >();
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
            requestId: 'model-budget-fixture',
          }),
        });
      if (path.endsWith('/ai/providers'))
        return json({
          items: [
            {
              id: providerId,
              name: '预算缺失模型',
              baseUrl: 'https://model.example.test/v1',
              hasApiKey: true,
              enabled: true,
              timeoutSeconds: 60,
              version: 0,
              insecureConnection: false,
              affectedFeatures: [],
            },
          ],
          total: 1,
          offset: 0,
          limit: 100,
        });
      if (path.endsWith('/ai/availability'))
        return json({
          features: ['breakdown', 'weekly_report', 'risk_advice', 'requirement_analysis'].map(
            (feature) => ({ feature, available: false, reason: 'AI_CONFIGURATION_UNAVAILABLE' }),
          ),
        });
      const match = /\/ai\/features\/([^/]+)(?:\/(template))?$/.exec(path);
      if (!match) return route.fallback();
      const feature = match[1] ?? '';
      const current = configs.get(feature) ?? {
        version: 0,
        temperature: null,
        promptTemplate: null,
        contextTokens: feature === 'breakdown' ? null : 64000,
        maxOutputTokens: 4096,
        model: 'unregistered-model',
      };
      configs.set(feature, current);
      if (match[2] === 'template')
        return json({
          feature,
          builtInTemplate: '内置 {{requirement}}',
          effectiveTemplate: current.promptTemplate ?? '内置 {{requirement}}',
          variables: ['requirement'],
          readOnlyConstraints: '固定授权和输出边界不变。',
          isCustom: current.promptTemplate !== null,
        });
      if (request.method() === 'PATCH') {
        const body = z
          .object({
            version: z.number(),
            temperature: z.number().nullable().optional(),
            promptTemplate: z.string().nullable().optional(),
            enabled: z.boolean().optional(),
            model: z.string().nullable().optional(),
            providerId: z.string().nullable().optional(),
            contextTokens: z.number().optional(),
            maxOutputTokens: z.number().optional(),
          })
          .passthrough()
          .parse(request.postDataJSON() as unknown);
        writes.push(body);
        current.version++;
        if (body.contextTokens !== undefined) current.contextTokens = body.contextTokens;
        if (body.maxOutputTokens !== undefined) current.maxOutputTokens = body.maxOutputTokens;
        if (body.model !== undefined) current.model = body.model;
        if (body.temperature !== undefined) current.temperature = body.temperature;
        if (body.promptTemplate !== undefined) current.promptTemplate = body.promptTemplate;
      }
      return json({
        feature,
        enabled: true,
        providerId,
        model: current.model,
        temperature: current.temperature,
        contextTokens: current.contextTokens,
        maxOutputTokens: current.maxOutputTokens,
        promptTemplate: current.promptTemplate,
        version: current.version,
        isCustom: current.promptTemplate !== null,
      });
    });
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
    await page.getByLabel('密码', { exact: true }).fill('correct-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: /星河研发团队/ }).click();
    await page.waitForURL(`**/organizations/${tenantA}/**`);
    await page.goto(`/organizations/${tenantA}/ai?tab=features`, { waitUntil: 'domcontentloaded' });
    const card = page.getByRole('region', { name: '需求拆解配置' });
    await card.getByLabel('温度（可空）').fill('1');
    await card.getByLabel('温度（可空）').press('Tab');
    await expect(card.getByText('已保存', { exact: true })).toBeVisible();
    expect(writes[0]).toEqual({ version: 0, confirmAffected: true, temperature: 1 });
    await card.getByLabel('业务提示词', { exact: true }).fill('当前策略 {{requirement}}');
    await card.getByRole('button', { name: '保存提示词' }).click();
    await expect(card.getByRole('button', { name: '保存提示词' })).toBeDisabled();
    await expect.poll(() => writes.length).toBe(2);
    expect(writes[1]).toEqual({
      version: 1,
      confirmAffected: true,
      promptTemplate: '当前策略 {{requirement}}',
    });
    await expect(card.getByLabel('模型标识')).toHaveValue('unregistered-model');
    await card.getByLabel('上下文限制（token，含输入与输出）').fill('128000');
    await card.getByLabel('最大输出 token').fill('8192');
    expect(writes).toHaveLength(2);
    await card.getByRole('button', { name: '保存模型参数' }).click();
    await expect.poll(() => writes.length).toBe(3);
    expect(writes[2]).toEqual({
      version: 2,
      confirmAffected: true,
      model: 'unregistered-model',
      contextTokens: 128000,
      maxOutputTokens: 8192,
    });
    await expect(card.getByRole('button', { name: '保存模型参数' })).toHaveCount(0);
    await expect(card.getByLabel('上下文限制（token，含输入与输出）')).toHaveValue('128000');
    const weekly = page.getByRole('region', { name: '项目周报配置' });
    await expect(weekly.getByLabel('上下文限制（token，含输入与输出）')).toHaveValue('64000');
    await expect(weekly.getByLabel('最大输出 token')).toHaveValue('4096');
    await expect(card.getByLabel('业务提示词', { exact: true })).toHaveValue(
      '当前策略 {{requirement}}',
    );
    const bounds = await card.boundingBox();
    expect(bounds && bounds.x + bounds.width <= width).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`ability-budgets-${width}.png`) });
  });
}
