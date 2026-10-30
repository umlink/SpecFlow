# V11-14（部分）附件预览与内嵌图片可见渲染

## 目标与边界

让七牛私有空间里的图片真正可见：正文 `aiflow-attachment:` 引用从占位文字变为真实图片，附件面板增加缩略图与放大/PDF 预览。这是 v1.1 路线图 V11-14（附件预览/缩略图）的主体，并消除 v1 遗留的「正文只渲染占位」短板。

不含：上传即生成服务端缩略图（仍取原图、前端缩放）、视频/Office 预览、全屏相册交互、正文编辑器光标处插入。

## 行为与验收

- **鉴权 blob 加载层**（`components/business/attachment-image.tsx`）：业务层只定义「附件 id → object URL」的注入式契约（Provider + `useAttachmentImageUrl`），features 层用 `features/work-items/api.ts` 的内容接口实现 loader；object URL 走会话缓存（上限 60 条 LRU，附件字节不可变）。
- **正文内嵌图片**：`MarkdownPreview` 的 sanitiser 与 `urlTransform` 放行 `aiflow-attachment:` 协议（react-markdown 默认 `defaultUrlTransform` 会剥掉非 http 协议——这是首次实现失败的原因），图片经 `InlineImage` 渲染：加载骨架 / 真实图片 / 失败说明；**无 Provider 或外部 http URL 仍显示占位、绝不加载外链**。任务/需求/迭代详情页包 `WorkItemAttachmentMedia` 提供上下文（评论卡在其内部自动继承）。
- **附件面板**：图片行显示缩略图（仅挂载行，避免与内嵌行视觉重复），点击或「预览」按钮打开弹窗；PDF 用浏览器内建阅读器（iframe + objectURL）。弹窗说明「内容通过鉴权接口取回，不使用七牛签名地址」。
- **权限**：内容接口每次请求都校验业务权限（403/404 → 失败态说明），符合 AC-055。

## 顺带修复

- `fetchAttachmentContent` 此前未指定 `parseAs: 'blob'`，openapi-fetch 默认按 JSON 解析 PNG 后 body 已消费，随后 `blob()` 抛「body already read」——面板下载按钮在真实环境其实也是坏的，本次一并修复。
- 架构分层：business 层禁止 import features（ESLint no-restricted-imports），因此加载层拆为「business 定义契约 + features 注入 loader」。

## 契约与数据影响

无契约变更。改动：新增 `components/business/attachment-image.tsx`（Provider/hook/InlineImage/Thumb + 4 条测试）、`features/work-items/attachment-media.tsx`（缓存 + loader 注入）、`attachments-card.tsx`（缩略图/预览/复制引用）、`markdown-preview.tsx`（sanitize + urlTransform + InlineImage）、三个详情页包 Provider。

## 验证结果

- `pnpm typecheck`、`eslint`（改动范围，`--max-warnings 0`）、`prettier --check`：通过。
- 单元测试：business **4/4**（加载成功渲染 blob、无 Provider/外链保持占位、失败说明、Markdown 经 sanitiser 与 urlTransform 后仍可渲染）；work-items 3/3；回归 tasks 12、requirements 14、iterations 15、reports 10、timesheets 11、`src/lib` 19。
- `pnpm build`：通过。
- 真实联调（真实后端 + 七牛）：DEMO-T-23 的正文图片真实显示（`img[alt=qa-dot.png]` ×2，页面两处描述区）、面板缩略图可见、点击弹出放大预览、PDF 预览路径同 iframe 逻辑；无控制台错误。
