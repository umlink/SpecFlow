import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { mockApi, tenantA } from './support/api-fixture.js';

const projectId = '00000000-0000-4000-8000-000000000010',
  requirementId = '00000000-0000-4000-8000-000000000012';
const resourceId = '00000000-0000-4000-8000-000000000091',
  otherId = '00000000-0000-4000-8000-000000000092',
  cid = '00000000-0000-4000-8000-000000000093',
  requestId = '00000000-0000-4000-8000-000000000094';
const now = '2026-10-30T00:00:00.000Z';
function envelope(data: unknown) {
  return { code: 0, data, message: 'OK', success: true, requestId: 'resource-ui-contract' };
}
async function setup(page: Page) {
  await mockApi(page);
  let done = false;
  const conversation = {
    id: cid,
    title: '需求分析',
    version: 1,
    nextSequence: 1,
    inFlightRequestId: null,
    updatedAt: now,
  };
  await page.route('**/api/tenants/*/ai/availability', (route) =>
    route.fulfill({
      json: envelope({
        features: [
          { feature: 'requirement_analysis', available: true, reason: null },
          { feature: 'breakdown', available: true, reason: null },
        ],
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
  await page.route(
    '**/api/tenants/*/projects/*/requirements/*/analysis-conversations**',
    async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/messages/stream')) {
        done = true;
        return route.fulfill({
          status: 200,
          contentType: 'text/event-stream',
          body: [
            `data: ${JSON.stringify({ type: 'started', requestId })}\n\n`,
            `data: ${JSON.stringify({ type: 'completed', result: { requestId, status: 'success', messageId: otherId, errorCode: null } })}\n\n`,
          ].join(''),
        });
      }
      if (url.pathname.endsWith('/messages')) {
        if (route.request().method() === 'POST') {
          done = true;
          return route.fulfill({
            status: 201,
            json: envelope({ requestId, status: 'success', messageId: otherId, errorCode: null }),
          });
        }
        return route.fulfill({
          json: envelope({
            conversation,
            items: done
              ? [
                  {
                    id: otherId,
                    sequence: 2,
                    role: 'assistant',
                    contentMd: '此需求围绕团队协作展开，建议补充异常分支。',
                    aiRequestId: requestId,
                    status: 'completed',
                    sourceManifest: {
                      requirementVersion: 0,
                      prdVersion: 2,
                      mode: 'all',
                      sources: [],
                      citations: [],
                    },
                    contextHash: 'fixture',
                    createdAt: now,
                  },
                ]
              : [],
            nextCursor: null,
          }),
        });
      }
      return route.fulfill({
        status: route.request().method() === 'POST' ? 201 : 200,
        json: envelope(
          route.request().method() === 'POST' ? conversation : { items: [], nextCursor: null },
        ),
      });
    },
  );
  await page.goto('/login');
  await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
  await page.getByLabel('密码', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.getByRole('button', { name: /星河研发团队/ }).click();
  await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
  await page.goto(`/organizations/${tenantA}/projects/${projectId}/requirements/${requirementId}`);
  await expect(page.getByRole('heading', { name: '统一登录体验' })).toBeVisible();
}
test('PRD tree, reading and theme stay usable at three desktop widths', async ({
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
  await page.getByRole('button', { name: '边界说明.md', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('resourceId=' + otherId));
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
test('AI analysis sends an explicit question and renders the stored response', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: 'AI 分析', exact: true }).click();
  await page.getByLabel('需求分析问题').fill('请检查需求遗漏');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByText('此需求围绕团队协作展开，建议补充异常分支。')).toBeVisible();
});

test('incremental breakdown selects PRD, explains coverage and confirms edited tasks', async ({
  page,
}, testInfo) => {
  await setup(page);
  await page.route('**/requirements/*/breakdown-requests/stream', async (route) => {
    const body: unknown = route.request().postDataJSON();
    expect(body).toMatchObject({
      sourceVersion: 0,
      selectedPrds: [{ resourceId, contentRevision: 1 }],
      messages: [{ role: 'user', contentMd: '请拆解该需求' }],
    });
    const result = {
      requestId,
      sourceVersion: 0,
      status: 'success',
      answerMd: '现有任务未覆盖权限异常处理，建议补充可验收任务。',
      contextHash: 'a'.repeat(64),
      staticPrototypeOnly: true,
      sources: [
        {
          sourceId: 'brief',
          name: '需求简要说明',
          category: 'brief',
          resourceId: null,
          contentRevision: 0,
        },
        {
          sourceId: resourceId,
          name: '用户流程.md',
          category: 'prd',
          resourceId,
          contentRevision: 1,
        },
      ],
      assessment: [
        {
          requirement: '权限异常处理',
          coverage: 'uncovered',
          taskIds: [],
          sourceIds: [resourceId],
          explanation: '尚缺少异常反馈，建议补充可验收任务。',
        },
      ],
      questions: ['错误提示文案是否已有约定？'],
      drafts: [
        {
          title: '补充权限异常反馈',
          descriptionMd: '根据用户流程补齐错误分支与验收。',
          priority: 'P2',
          estimateHours: null,
          sourceIds: [resourceId],
        },
      ],
    };
    return route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: [
        `data: ${JSON.stringify({ type: 'started', requestId })}\n\n`,
        `data: ${JSON.stringify({ type: 'preview', text: '正在核对覆盖与待确认问题…' })}\n\n`,
        `data: ${JSON.stringify({ type: 'completed', result })}\n\n`,
      ].join(''),
    });
  });
  await page.route('**/requirements/*/confirm-breakdown', async (route) => {
    const body: unknown = route.request().postDataJSON();
    expect(body).toMatchObject({
      requestId,
      sourceVersion: 0,
      tasks: [{ title: '补充登录与权限异常反馈', priority: 'P2', estimateHours: null }],
    });
    expect(JSON.stringify(body)).not.toContain('sourceIds');
    return route.fulfill({ json: envelope({ requestId, createdTasks: [{ id: otherId }] }) });
  });
  await page.getByRole('link', { name: 'AI 拆解', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'AI 需求拆解', exact: true })).toBeVisible();
  await page.getByRole('checkbox', { name: '用户流程.md', exact: true }).check();
  await page.getByLabel('输入拆解对话消息').fill('请拆解该需求');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByRole('heading', { name: '覆盖评估', exact: true })).toBeVisible();
  await expect(page.getByText('错误提示文案是否已有约定？')).toBeVisible();
  await page.getByLabel('草稿 1 标题').fill('补充登录与权限异常反馈');
  for (const width of [1440, 1280, 1024]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate<boolean>('document.documentElement.scrollWidth <= innerWidth')).toBe(
      true,
    );
    await page.screenshot({ path: testInfo.outputPath(`breakdown-${width}.png`), fullPage: true });
  }
  await page.getByRole('button', { name: '确认创建 1 个任务' }).click();
  await expect(page.getByText('已创建 1 个任务')).toBeVisible();
});
