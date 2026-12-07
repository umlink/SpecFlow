import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010',
  requirementId = '00000000-0000-4000-8000-000000000012';
const resourceId = '00000000-0000-4000-8000-000000000091',
  otherId = '00000000-0000-4000-8000-000000000092';
const now = '2026-10-30T00:00:00.000Z';
function envelope(data: unknown) {
  return { code: 0, data, message: 'OK', success: true, requestId: 'resource-ui-contract' };
}
async function setup(page: Page) {
  await mockApi(page);
  await page.route('**/projects/*/iterations/names', (route) =>
    route.fulfill({
      json: envelope({
        items: [
          { id: '00000000-0000-4000-8000-000000000014', name: '迭代一', status: 'in_development' },
        ],
      }),
    }),
  );
  await page.route('**/requirements/*/task-summary', (route) =>
    route.fulfill({
      json: envelope({
        counts: { todo: 0, in_progress: 0, blocked: 0, done: 0, cancelled: 0 },
        dataAsOf: now,
      }),
    }),
  );
  await page.route('**/api/tenants/*/projects/*/requirements/*/resources**', async (route) => {
    const url = new URL(route.request().url());
    const category = url.searchParams.get('category') ?? 'prd';
    if (url.pathname.endsWith('/markdown'))
      return route.fulfill({
        json: envelope({
          resourceId,
          contentRevision: 1,
          sha256: 'fixture',
          markdown:
            '# 业务目标\n\n帮助团队快速了解需求。\n\n## 验收标准\n\n- 可以选择不同 PRD\n- 不执行原始 HTML',
          headings: [
            { id: 'line-1', title: '业务目标', level: 1 },
            { id: 'line-5', title: '验收标准', level: 2 },
          ],
        }),
      });
    if (url.pathname.endsWith('/preview-tickets'))
      return route.fulfill({
        status: 201,
        json: envelope({
          ticket: 'test-ticket',
          expiresAt: now,
          renderOrigin: 'http://127.0.0.1:5174',
        }),
      });
    const node = {
      id: resourceId,
      category,
      nodeType: 'file',
      parentId: null,
      name: category === 'prd' ? '用户流程.md' : '需求交互.html',
      sortOrder: 0,
      attachmentId: otherId,
      contentRevision: 1,
      version: 1,
      createdBy: otherId,
      uploaderId: otherId,
      updatedAt: now,
      mimeType: category === 'prd' ? 'text/markdown' : 'text/html',
      sizeBytes: 300,
    };
    return route.fulfill({
      json: envelope({
        treeVersion: 2,
        prdVersion: 2,
        canManage: true,
        previewAvailable: true,
        items:
          category === 'prd'
            ? [node, { ...node, id: otherId, name: '边界说明.md', sortOrder: 1 }]
            : [node],
      }),
    });
  });
  await page.route('http://127.0.0.1:5174/api/requirement-preview/render', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      headers: {
        'content-security-policy':
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; sandbox allow-scripts; frame-ancestors http://127.0.0.1:5173",
      },
      body: '<!doctype html><html lang="zh"><meta charset="utf-8"><body><button onclick="this.textContent=\'已点击\'">体验交互</button><p id="isolation"></p><script>try{parent.document.body;document.querySelector("#isolation").textContent="隔离失败"}catch{document.querySelector("#isolation").textContent="父页面已隔离"}</script></body></html>',
    }),
  );
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('button', { name: /星河研发团队/ })).toBeVisible();
  await page.goto(`/organizations/${tenantA}/projects/${projectId}/requirements/${requirementId}`);
  await expect(page.getByRole('heading', { name: '统一登录体验' })).toBeVisible();
}
test('PRD selector and collapsible outline stay usable at desktop widths', async ({
  page,
}, testInfo) => {
  await setup(page);
  await page.getByRole('button', { name: 'PRD 文档', exact: true }).click();
  await expect(page.getByRole('heading', { name: '业务目标' })).toBeVisible();
  for (const width of [1440, 1280, 1024]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(
      await page.evaluate<boolean>('document.documentElement.scrollWidth <= window.innerWidth'),
    ).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`prd-${width}.png`), fullPage: true });
  }
  await expect(page.getByRole('complementary', { name: '资料列表' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '上移', exact: true })).toHaveCount(0);
  const body = page.getByRole('region', { name: 'PRD 文档', exact: true }).locator('.tiptap');
  const expanded = await body.boundingBox();
  await page.getByRole('button', { name: '收起大纲' }).click();
  await expect(page.getByRole('navigation', { name: '文档大纲' })).toBeHidden();
  const collapsed = await body.boundingBox();
  if (!expanded || !collapsed) throw new Error('Missing PRD layout bounds');
  expect(collapsed.width).toBeGreaterThan(expanded.width);
  await page.getByRole('combobox', { name: '选择 PRD', exact: true }).click();
  await page.getByRole('combobox', { name: '选择 PRD搜索', exact: true }).fill('边界');
  await page.getByRole('option', { name: '边界说明.md', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('resourceId=' + otherId));
  await expect(page.getByRole('button', { name: '展开大纲' })).toBeVisible();
  await page.getByRole('button', { name: '展开大纲' }).click();
  await page.getByRole('link', { name: '验收标准', exact: true }).click();
  await expect(page.getByRole('heading', { name: '验收标准', exact: true })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('prd-selector-outline.png'), fullPage: true });
});
test('HTML preview executes interaction while the parent stays inaccessible', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: '交互稿', exact: true }).click();
  const frame = page.frameLocator('iframe[title="交互稿：需求交互.html"]');
  await expect(frame.getByText('父页面已隔离')).toBeVisible();
  await frame.getByRole('button', { name: '体验交互' }).click();
  await expect(frame.getByRole('button', { name: '已点击' })).toBeVisible();
  expect(await page.locator('iframe').getAttribute('sandbox')).toBe('allow-scripts');
});

test('deployment CSP permits only the configured preview origin and its ticket form', async ({
  page,
}) => {
  const template = await readFile(
    new URL('../../deploy/nginx/nginx.conf', import.meta.url),
    'utf8',
  );
  const csp = /add_header Content-Security-Policy "([^"]+)"/.exec(template)?.[1];
  if (!csp) throw new Error('Missing main-host CSP');
  const origin = 'http://127.0.0.1:5174';
  await page.route('**/csp-preview-fixture', (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: {
        'content-security-policy': csp.replaceAll('${REQUIREMENT_PREVIEW_ORIGIN}', origin),
      },
      body: `<meta charset="utf-8"><form method="post" target="isolated-preview" action="${origin}/api/requirement-preview/render"><input type="hidden" name="ticket" value="test-only"><button>打开预览</button></form><iframe title="CSP 预览" name="isolated-preview" sandbox="allow-scripts"></iframe>`,
    }),
  );
  await page.route(`${origin}/api/requirement-preview/render`, (route) => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().postData()).toBe('ticket=test-only');
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<meta charset="utf-8"><p>隔离来源预览成功</p>',
    });
  });
  await page.goto('/csp-preview-fixture');
  await page.getByRole('button', { name: '打开预览' }).click();
  await expect(page.frameLocator('iframe').getByText('隔离来源预览成功')).toBeVisible();
  expect(csp.replaceAll('${REQUIREMENT_PREVIEW_ORIGIN}', origin)).not.toContain('frame-src *');
});

for (const width of [1440, 1280, 1024])
  test(`PRD TipTap reading preserves rich Markdown at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await setup(page);
    await page.route('**/resources/*/markdown', (route) =>
      route.fulfill({
        json: envelope({
          resourceId,
          contentRevision: 1,
          sha256: 'reading-fixture',
          markdown:
            '# 兼容阅读\n\n段落之间保持舒适的间距。\n\n#### 四级标题\n\n##### 五级标题\n\n###### 六级标题\n\n公式 $E=mc^2$。脚注[^note]。\n\n| 范围 | 状态 |\n| :--- | ---: |\n| TipTap | 统一阅读 |\n\n- [x] 阅读兼容\n- [ ] 实际开发\n\n```json\n{"safe":true}\n```\n\n```mermaid\nflowchart LR\n  A[Markdown] --> B[TipTap]\n```\n\n[^note]: 支持脚注正文与返回引用。',
          headings: [
            { id: 'line-1', title: '兼容阅读', level: 1 },
            { id: 'line-11', title: '六级标题', level: 6 },
          ],
        }),
      }),
    );
    await page.getByRole('button', { name: 'PRD 文档', exact: true }).click();
    const body = page
      .locator('.tiptap')
      .filter({ has: page.getByRole('heading', { name: '兼容阅读' }) });
    await expect(body).toHaveAttribute('contenteditable', 'false');
    await expect(body.getByRole('heading', { level: 6 })).toHaveText('六级标题');
    await expect(body.locator('.katex')).toHaveCount(1);
    await expect(body.getByRole('region', { name: '脚注' })).toBeVisible();
    await expect(body.getByRole('columnheader', { name: '状态' })).toHaveCSS('text-align', 'right');
    await expect(body.getByRole('button', { name: '复制代码' })).toHaveCount(1);
    await expect(body.locator('svg[id^="aiflow-mermaid-"]')).toBeVisible();
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
      true,
    );
    await page.screenshot({
      path: testInfo.outputPath(`tiptap-reading-${width}.png`),
      fullPage: true,
    });
  });
