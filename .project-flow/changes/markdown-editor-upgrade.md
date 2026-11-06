# Markdown 编辑器升级：@uiw/react-md-editor 通用组件

状态：历史记录；2026-11-06 已由用户确认迁移至 [TipTap 3.33.0](markdown-editor-tiptap.md)，本文仅保留当轮选型与验证记录。日期：2026-10-30。选型经用户多轮确认（对比 Milkdown / Cherry / Vditor / TipTap 等，最终定案 @uiw/react-md-editor）。历史检查结果见文末，当前剩余项见 [交付状态](delivery-status-sync.md)。

## 目标与边界

替换需求/任务描述的裸 Textarea 为带工具栏与分栏预览的通用 Markdown 编辑器；编辑与预览共用一条渲染管线。支持表格、图片、视频、Mermaid、KaTeX；附件上传走现有附件接口。对应 REQ-004/013（需求、任务描述编辑）与 design.md 描述区规则；不改数据库、不改后端、不改 B-05 状态机。

## 选型依据（摘要）

- 周下载 35 万+、MIT、React 19 原生、2026-08 仍在发版；编辑器本体 5.9KB gzip。
- 预览底层同为 react-markdown + unified，与现有 `MarkdownPreview`（rehype-sanitize + `aiflow-attachment:` 白名单）同构，净化边界不破坏。
- 已知短板接受：光标跳动类 issue（集成后以测试覆盖保存流）、textarea 样式 `!important`（接受默认排版）、无障碍缺口（不阻塞）。
- 视频无原生支持：以 img 节点 + 视频扩展名分流实现（见下）。

## 渲染管线（编辑预览与只读页共用）

新增公共模块输出统一渲染要素，`MarkdownPreview` 与编辑器 `previewOptions` 共同消费：

1. `sanitizeSchema`：沿用现有（`aiflow-attachment:` 加入 src 协议白名单，外链图片永不加载）。
2. Mermaid：代码块语言 `mermaid` → `React.lazy` 懒加载渲染（约 1MB，仅正文出现时拉取）。
3. KaTeX：`remark-math` + `rehype-katex` + katex CSS。
4. 视频：img 节点 src 为 `aiflow-attachment:<uuid>` 且 alt/文件名为 `.mp4/.webm/.mov/.m4v` 时渲染 `<video controls>`，复用附件 blob 权限加载（useAttachmentImageUrl 同源缓存）；其余仍走 `InlineImage`。
5. 只读页（详情页非编辑态）同步获得以上能力，避免"编辑可见、保存后不可见"。

## 通用编辑组件

`web/src/components/business/markdown-editor.tsx`：

- 受控 `value`/`onChange`，`textareaProps` 透传 aria-label/placeholder，保持现有测试查询兼容。
- 自定义"上传附件"工具栏命令：文件选择器 → `uploadAttachment(tenantId, projectId, file)` → 插入 `![文件名](aiflow-attachment:<id>)`。
- 粘贴图片：`textareaProps.onPaste` 捕获剪贴板文件，上传后在光标处插入引用；首版仅支持单文件，多文件/拖拽放二期。
- 需要 `tenantId`/`projectId` props 以确定上传作用域；无权限时隐藏上传命令。
- 显式引入 `markdown-editor.css` 与 `markdown-preview` CSS；html `data-color-mode` 固定 light。

## 接入点（仅描述字段；标题/阻塞原因仍为纯文本 Textarea）

| 文件                            | 字段                                       |
| ------------------------------- | ------------------------------------------ |
| `requirement-create-dialog.tsx` | `requirement-description`（descriptionMd） |
| `requirement-detail-page.tsx`   | 描述编辑态                                 |
| `task-create-dialog.tsx`        | `task-description`（descriptionMd）        |
| `task-detail-page.tsx`          | 描述编辑态                                 |

AI 拆解草稿无 Markdown 正文（title/estimate 结构化字段），不接入。编辑器上传的附件初始为 temp 状态，随文档保存走既有 inline/mount 解析（后端 `markdown-references.ts` 从正文提取 `aiflow-attachment:` 引用，契约不变）。

## 验证边界

- `pnpm typecheck`/`lint`/`test`/`build` 全量通过（test 36 文件 160 项）；受影响页面单测保持通过（编辑器渲染真实 textarea，label 查询不变）。
- 真实联调（临时 Playwright spec 走真实后端 + 演示账号，运行后已删除，凭据不入库）：
  - 编辑器渲染（工具栏 + 自定义上传命令 + 分栏预览）通过；
  - 表格 / KaTeX（.katex）/ Mermaid（懒加载 svg，约 1MB 独立 chunk）在编辑预览与只读侧均渲染，保存后刷新回显一致；
  - 附件上传完整闭环通过：本地 `server/.env` 已补 QINIU 五项配置（用户提供，2026-10-30）后，真实上传 → 插入 `aiflow-attachment:` 引用 → 保存 → 只读侧权限校验 blob 图片回显。
- 联调中修复一处真实缺陷：上传失败/完成时占位符替换依赖 effect 同步的 valueRef 存在竞态，改为 onChange 回调内同步维护 latestRef。
- 已知边界：七牛 bucket 为 `fresume`（static.wktline.com 私有域名），配额与目录前缀沿用后端现有策略；拖拽多文件、编辑器内附件管理不在本轮。
- 历史问题：当轮发现 E2E 契约基线失败（bootstrap 5/7 等）；后续 `115018d` 已修复基线，本轮工作台记录另有 bootstrap 7/7。保留原失败范围，不再把这一历史基线问题列为当前未修复项。
