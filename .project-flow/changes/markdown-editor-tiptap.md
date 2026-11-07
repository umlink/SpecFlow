# 通用 Markdown 编辑器迁移至 TipTap

状态：已实现（2026-11-06）。用户要求将通用 Markdown 编辑器切换为最新稳定的 TipTap，原 `@uiw/react-md-editor` 不再使用。

## 后续统一改造（当前实现）

以下补充取代初次迁移记录中「只存 Markdown、读侧不变、单一上传入口和点击下载」的描述；下文保留各轮历史实现与当轮验证范围。

- 需求、任务、缺陷及平台接入教程逐字段使用版本化 JSON 正文；后端生成 Markdown 投影，AI 流式输出、报告与评论继续沿用 Markdown。新增可空 `documents_json` 列，兼容旧记录和旧客户端写入，接口契约与生成类型同步更新。
- 工具栏代码按钮应用行内代码，独立代码块移到文本样式菜单；表格提供行列选择及增删操作；编辑器可全屏切换；图片支持右上、右下等比缩放、带文案的居中/左对齐，以及阅读态独立预览。
- 图片和附件上传拆为两个入口，正文文件保持独立于附件挂载列表；扩充常见 Office、文本、压缩及音视频上传类型，保留大小、MIME、内容签名和归档边界检查。
- 正文文件与独立附件名称使用统一带配色的 `FileIcon`，悬停显示斜向上箭头，点击在新标签页打开鉴权附件页面；浏览器支持的格式预览，其余提供下载，不引入在线 Office 服务。
- 修复独立 Markdown 图片被解析为根级行内节点导致后续插入失败，以及代码块内上传文件时不合法的插入位置；评论使用内聚焦描边，空评论区域不显示底部分隔线。
- 定向浏览器 Mock 用例覆盖附件页面的预览/403、正文资源上传、代码/表格/图片编辑和文件链接新标签页交互。专用测试库已验证正文引用与常见格式上传；真实七牛云、生产迁移及全量回归不由这些检查推导。

## Mermaid 编辑扩展（2026-11-07）

当前 Mermaid 块已增加工具栏入口及块内「源码 / 预览」切换，沿用已有 `codeBlock` 和 `language`，阅读态仍直接渲染图表。本条取代下文初次迁移「编辑区仅显示代码块」的边界；详细验收与实际验证见 [Mermaid 编辑](markdown-mermaid-editing.md)。

## 范围

- 重写 `web/src/components/business/markdown-editor.tsx`，需求、任务、迭代、缺陷、平台接入教程等现有调用点继续复用同一组件与 `value/onChange` 契约。
- 存储值仍为 Markdown 字符串，不改为 HTML；读侧继续使用现有 `react-markdown + remark-gfm + rehype-sanitize` 安全渲染链路。
- 工具栏提供撤销/重做、段落样式、加粗、斜体、删除线、行内代码、无序/有序/任务列表、引用、代码块、分隔线、链接、表格和附件上传。
- 保留粘贴/拖拽图片上传、`aiflow-attachment:<id>` 引用、权限校验图片加载、`fill` 与 `preview="live"` 兼容行为。

## 依赖与实现决策

- 锁定 TipTap 3.33.0：`@tiptap/react`、`@tiptap/core`、`@tiptap/pm`、`@tiptap/starter-kit`、`@tiptap/markdown`、`@tiptap/extension-image`、`@tiptap/extension-placeholder`、`@tiptap/extension-table`、`@tiptap/extension-list`。
- 使用官方 `@tiptap/markdown` 扩展完成 Markdown 解析与序列化；`setContent`/`getMarkdown` 均使用 Markdown 内容类型。
- 图片扩展补充 `parseMarkdown`/`renderMarkdown` 与附件 NodeView；图片以行内节点保存，避免未知节点被丢弃或产生非法文档结构。
- 移除 `@uiw/react-md-editor`、`@uiw/react-markdown-preview` 依赖及对应 CSS 引入。

## 已知边界

- TipTap 是富文本编辑器，KaTeX 数学语法在编辑区按普通文本显示，读侧仍按原 Markdown 渲染；Mermaid 代码块保留为代码块，读侧仍渲染图表。
- 未被 TipTap schema 建模的扩展 Markdown 语法可能被规范化；业务字段仍保持 Markdown 源文契约，读侧渲染不变。
- 真实对象存储上传、浏览器粘贴/拖拽、生产容量与全量回归未在本轮执行。

## 验证

- Web `typecheck`、`lint`、`build` 通过。
- `markdown-copy.test.tsx` 3/3、`requirement-detail-page.test.tsx` 10/10 通过。
- 临时往返用例确认含 `aiflow-attachment:` 图片的 Markdown 可加载、显示并序列化保留，验证后已删除临时用例。
- 未运行 Web 全量测试与浏览器真实上传验收。

## 正文资源与独立附件调整（2026-11-06）

按用户明确确认的三个场景实现：编辑器上传图片后写入正文图片引用；其他允许的文件写入带文件名的正文链接；附件区只展示和统计独立挂载。底层复用现有上传与内容读取接口、临时/正式引用及补偿清理，不新增存储或公开下载地址。

正文链接加入引用提取，图片 MIME 校验仍只针对图片节点；正文文件每次点击经鉴权下载。保留既有 aiflow-attachment 稳定引用，历史正文图片无需迁移。编辑器批量上传顺序插入，上传中切换正文或卸载时不回写迟到结果。

本次验证：前端正文上传/显示/下载及独立附件定向测试 17 项通过；后端引用解析单元测试 3 项通过；专用测试库附件集成测试 3 项通过（其余 14 项未运行），覆盖正文文件激活、跨项目拒绝、独立附件列表过滤、双用途引用及最后引用解除清理；浏览器 Mock 上传创建任务流程 1 项通过。真实七牛云上传未在本轮执行。
