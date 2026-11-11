import { z } from 'zod';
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
  const rows: unknown[] = [];
  let deleted = false;
  type Candidate = {
    draftId: string;
    title: string;
    descriptionMd: string | null;
    priority: 'P0' | 'P1' | 'P2' | 'P3';
    estimateHours: string | null;
    assigneeId: string | null;
    sourceIds: string[];
  };
  const candidate: Candidate = {
    draftId: '01900000-0000-7000-8000-000000000099',
    title: '补充异常反馈',
    descriptionMd: '处理登录失败和权限不足。',
    priority: 'P1' as const,
    estimateHours: null,
    assigneeId: null,
    sourceIds: ['brief'],
  };
  const makeDrafts = () => ({
    schemaVersion: 1 as const,
    sourceRequestId: requestId,
    sourceMessageId: requestId,
    sourceVersion: 0,
    sourceSnapshot: {
      contextHash: 'a'.repeat(64),
      selectedPrds: [{ resourceId, contentRevision: 1 }],
    },
    state: 'pending' as 'pending' | 'confirmed',
    drafts: [candidate],
    selectedDraftIds: [candidate.draftId],
    confirmation: null as null | {
      confirmedAt: string;
      createdTasks: Array<{ draftId: string; id: string; code: string }>;
    },
  });
  let currentDraft: ReturnType<typeof makeDrafts> | null = null;
  let draftVersion = 0;
  const draftResponse = () => ({
    draftVersion,
    draftSet: currentDraft,
    sourceState: 'current',
    changedReasons: [],
  });
  const conversation = {
    id: cid,
    title: 'AI 助手',
    draftVersion: 0,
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
      const path = new URL(route.request().url()).pathname;
      const method = route.request().method();
      if (method === 'DELETE') {
        deleted = true;
        rows.splice(0);
        currentDraft = null;
        return route.fulfill({ status: 204, body: '' });
      }

      const edit = z.object({
        draftVersion: z.number(),
        drafts: z.array(
          z.object({
            draftId: z.string(),
            title: z.string(),
            descriptionMd: z.string().nullable().optional(),
            priority: z.enum(['P0', 'P1', 'P2', 'P3']),
            assigneeId: z.string().nullable().optional(),
            estimateHours: z.string().nullable().optional(),
          }),
        ),
        selectedDraftIds: z.array(z.string()),
      });
      if (path.endsWith('/draft-set/confirm')) {
        const body = edit.parse(route.request().postDataJSON());
        expect(body.drafts[0]?.title).toBe('人工修改后的登录异常反馈');
        if (!currentDraft) throw new Error('Missing current draft');
        currentDraft.state = 'confirmed';
        currentDraft.confirmation = {
          confirmedAt: now,
          createdTasks: [{ draftId: candidate.draftId, id: otherId, code: 'FLOW-T-9' }],
        };
        draftVersion++;
        return route.fulfill({
          json: envelope({ draftVersion, confirmation: currentDraft.confirmation }),
        });
      }
      if (path.endsWith('/draft-set')) {
        if (method === 'PATCH') {
          const body = edit.parse(route.request().postDataJSON());
          if (currentDraft)
            currentDraft = {
              ...currentDraft,
              drafts: body.drafts.map((d) => ({ ...candidate, ...d })),
              selectedDraftIds: body.selectedDraftIds,
            };
          draftVersion++;
        }
        return route.fulfill({ json: envelope(draftResponse()) });
      }
      if (path.endsWith('/messages/stream')) {
        const body = z
          .object({
            intent: z.enum(['discussion', 'breakdown']),
            question: z.string(),
            context: z.object({
              mode: z.string(),
              documents: z
                .array(z.object({ resourceId: z.string(), contentRevision: z.number() }))
                .optional(),
            }),
          })
          .parse(route.request().postDataJSON());
        if (body.intent === 'breakdown') {
          expect(body.context).toMatchObject({
            mode: 'selected',
            documents: [{ resourceId, contentRevision: 1 }],
          });
          currentDraft = makeDrafts();
          draftVersion++;
        }
        const answerMd =
          body.intent === 'breakdown'
            ? '建议补充登录异常反馈。'
            : '此需求围绕团队协作展开，建议补充异常分支。';
        rows.push({
          id: crypto.randomUUID(),
          sequence: rows.length + 1,
          role: 'user',
          contentMd: body.question,
          intent: body.intent,
          payload: null,
          status: 'completed',
          aiRequestId: requestId,
          sourceManifest: null,
          contextHash: 'fixture',
          createdAt: now,
        });
        rows.push({
          id: requestId,
          sequence: rows.length + 1,
          role: 'assistant',
          contentMd: answerMd,
          intent: body.intent,
          status: 'completed',
          aiRequestId: requestId,
          sourceManifest: {
            requirementVersion: 0,
            prdVersion: 2,
            mode: body.context.mode,
            sources: [],
            citations: [],
          },
          contextHash: 'fixture',
          createdAt: now,
          payload: {
            schemaVersion: 1,
            intent: body.intent,
            output: {
              answerMd,
              questions: [],
              drafts: currentDraft?.drafts ?? [],
              assessment: [],
              citations: [],
            },
            confirmation: null,
          },
        });
        conversation.version += 2;
        conversation.nextSequence += 2;
        conversation.draftVersion = draftVersion;
        return route.fulfill({
          contentType: 'text/event-stream',
          body: `data: ${JSON.stringify({ type: 'started', requestId })}\n\ndata: ${JSON.stringify({ type: 'preview', text: '正在分析需求…' })}\n\ndata: ${JSON.stringify({ type: 'completed', result: { requestId, status: 'success', messageId: requestId, errorCode: null, intent: body.intent, conversationVersion: conversation.version, draftVersion } })}\n\n`,
        });
      }
      if (path.endsWith('/messages'))
        return route.fulfill({ json: envelope({ conversation, items: rows, nextCursor: null }) });
      return route.fulfill({
        json: envelope(
          method === 'POST'
            ? conversation
            : { items: deleted ? [] : [conversation], nextCursor: null },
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
test('unified assistant restores its stored discussion after refresh', async ({ page }) => {
  await setup(page);
  await expect(page.getByRole('button', { name: 'AI 分析', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'AI 助手', exact: true }).click();
  await expect(page).toHaveURL(/breakdown/);
  const prompt = page.getByRole('textbox', { name: '需求讨论问题' });
  await prompt.fill('请检查需求遗漏');
  await prompt.press('Shift+Enter');
  await expect(prompt).toHaveValue('请检查需求遗漏\n');
  await prompt.press('Enter');
  await expect(page.getByText('此需求围绕团队协作展开，建议补充异常分支。')).toBeVisible();
  await page.reload();
  await expect(page.getByText('此需求围绕团队协作展开，建议补充异常分支。')).toBeVisible();
});
for (const width of [1440, 1280, 1024])
  test(`assistant drafts persist and confirm at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await setup(page);
    await page.getByRole('button', { name: 'PRD 文档', exact: true }).click();
    await expect(page).toHaveURL(/tab=prd/);
    await expect(page.getByRole('link', { name: 'AI 助手', exact: true })).toHaveAttribute(
      'href',
      /tab%3Dprd/,
    );
    await page.getByRole('link', { name: 'AI 助手', exact: true }).click();
    await expect(page).toHaveURL(/breakdown/);

    await page.getByRole('button', { name: '参考资料', exact: true }).click();
    await page.getByRole('checkbox', { name: '采用全部 PRD', exact: true }).uncheck();
    await page.getByRole('checkbox', { name: '用户流程.md · r1', exact: true }).check();
    await page.getByRole('button', { name: '参考资料', exact: true }).click();

    await page.getByRole('button', { name: '生成任务草稿', exact: true }).click();
    await expect(page.getByText('建议补充登录异常反馈。', { exact: true })).toBeVisible();
    await expect(
      page.locator('[data-slot="bubble"][data-variant="outline"]').filter({
        hasText: '建议补充登录异常反馈。',
      }),
    ).toBeVisible();
    await expect(
      page.locator('[data-slot="bubble"][data-variant="outline"]').filter({
        has: page.getByRole('region', { name: '当前任务草稿' }),
      }),
    ).toBeVisible();

    await page.getByLabel('标题', { exact: true }).fill('人工修改后的登录异常反馈');
    await expect(page.getByRole('complementary', { name: '参考资料与任务草稿' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '资料与草稿', exact: true })).toHaveCount(0);
    await expect(
      page
        .locator('[data-slot="message-scroller-content"]')
        .getByRole('region', { name: '当前任务草稿' }),
    ).toBeVisible();
    await page.getByRole('button', { name: '保存草稿', exact: true }).click();
    await expect(page.getByRole('button', { name: '保存草稿', exact: true })).toBeDisabled();
    await page.reload();

    await expect(page.getByLabel('标题', { exact: true })).toHaveValue('人工修改后的登录异常反馈');
    expect(
      await page.evaluate<boolean>('document.documentElement.scrollWidth <= window.innerWidth'),
    ).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`assistant-${width}.png`), fullPage: true });
    await page.getByRole('button', { name: '确认创建', exact: true }).click();
    await expect(
      page
        .locator('[data-slot="message-scroller-content"]')
        .getByRole('region', { name: '任务创建确认' }),
    ).toBeVisible();
    await expect(page.getByRole('dialog', { name: /创建选中的/ })).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath(`assistant-confirmation-${width}.png`),
      fullPage: true,
    });
    await page.getByRole('button', { name: '确认创建任务', exact: true }).click();
    await expect(page.getByRole('link', { name: 'FLOW-T-9', exact: true })).toBeVisible();

    await page.getByRole('link', { name: '返回需求', exact: true }).click();
    await expect(page).toHaveURL(/tab=prd/);
  });

test('deleting a saved session clears the selected session and unsent input', async ({ page }) => {
  await setup(page);
  await page.getByRole('link', { name: 'AI 助手', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'AI 助手', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: '需求讨论问题' }).fill('本地待放弃的补充');
  await page.getByRole('button', { name: '删除当前会话', exact: true }).click();
  await page.getByRole('button', { name: '确认删除', exact: true }).click();
  await expect(page.getByText('先把需求聊清楚', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '需求讨论问题' })).toHaveValue('');
  await expect(page.getByRole('button', { name: '历史会话', exact: true })).toContainText('新会话');
  await expect(page.getByRole('dialog', { name: '放弃未保存的修改？' })).toHaveCount(0);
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
