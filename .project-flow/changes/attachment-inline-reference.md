# FE-20 附件引用一键复制（Markdown 内嵌图片的落地动作）

## 目标与边界

补齐 REQ-015「Markdown 内嵌图片」在编辑侧的最后一步。服务端早已支持在正文里用 `aiflow-attachment:<id>` 作为图片 URL 并在列表中标注 `referenceType: inline`（AC-102、AC-053～AC-056），但前端从未暴露这个格式，用户既不知道语法也无法生成，等于内嵌图片功能无法使用。

不含：正文编辑器内的光标处插入（当前描述编辑是受控文本框，插入点管理会引入新的编辑耦合，收益/风险比不划算）、图片的可见渲染（见已知遗留）、七牛存储配置。

## 行为与验收

- 附件面板中，**图片类型**（`mimeType` 以 `image/` 开头）的附件行新增「复制引用」按钮，复制内容为 `![文件名](aiflow-attachment:附件ID)`——与服务端 `markdown-references.ts` 解析规则完全一致（仅 image 节点内的 `aiflow-attachment:` 前缀 URL 被识别）。
- 复制成功按钮变「已复制」；剪贴板不可用时提示手动格式，不静默。
- 非图片附件不提供该按钮（服务端只把图片节点计入内嵌引用）。
- 面板说明补充操作路径：「图片可复制引用后粘贴到描述中，保存即内嵌显示」。

## 契约与数据影响

无契约变更。改动集中在 `web/src/features/work-items/attachments-card.tsx`，新增 `attachments-card.test.tsx`（3 条：复制内容精确匹配服务端解析格式、非图片不给入口、剪贴板失败给出手动格式）。

## 验证结果

- `pnpm typecheck`、`eslint`（改动范围，`--max-warnings 0`）、`prettier --check`：通过。
- 单元测试：work-items **3/3**（新增）；回归 requirements 14、tasks 12、iterations 15、timesheets 11。
- `pnpm build`：通过。

## 已知遗留

1. **端到端未验证**：开发库未配置七牛 Kodo（`STORAGE_*` 缺失），上传接口返回 `STORAGE_NOT_CONFIGURED`，因此「上传 → 复制引用 → 粘贴 → 保存 → 列表标记 inline」整条链路没有真实数据证据。服务端解析规则有单测覆盖（复制内容按解析器逐字符构造）。
2. **内嵌图片在正文里渲染为占位**：`MarkdownPreview` 出于安全设计把所有 `<img>` 渲染成「（内嵌图片，见附件面板）」——内嵌资源受 Bearer 保护，不能作为 `<img src>` 直链加载。要让图片真正可见，需要前端在渲染层对 `aiflow-attachment:` 引用发起带鉴权的 blob 请求并管理 objectURL 生命周期，这是一个独立的、值得单独立项的改动。
