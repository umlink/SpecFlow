# Mermaid 代码块编辑与预览

状态：已实现，完成定向验证（2026-11-07）。

## 目标与边界

对应 REQ-003/004/012/014、AC-066 与 NFR-014，共用 TipTap 编辑器增加 Mermaid 图表入口及块内源码/预览切换。沿用已有 `codeBlock` 和 `language: mermaid`，不增加节点、依赖、接口、数据库字段或迁移。

## 行为与验收

- 工具栏「Mermaid 图表」先选择类型：流程图、时序图、类图、状态图、实体关系图、甘特图、饼图、思维导图，再插入对应可编辑示例。选区仅替换所选文字，光标插入保留前后正文；若光标在代码块内，新图表插在该块之后，保留原有代码。其他 Mermaid 语法仍可在源码中自行编写。
- Mermaid 块默认显示源码，支持「源码 / 预览」切换。预览复用统一安全 Markdown/Mermaid 渲染链路，按需加载；语法错误显示既有错误提示和源码，可切回修正。
- 预览状态仅属于 UI，不写入 JSON/Markdown，不触发正文修改或占用撤销步骤。预览时保留 ProseMirror 源码 DOM，返回后继续编辑。
- 保存、重新打开及 JSON/Markdown 往返保留语言与源码；阅读态只显示图表，不重复展示源码。只读 NodeView 显式提供隐藏的源码挂载位置，避免 TipTap 将原始源码追加到预览旁。普通代码块保持原编辑行为；禁用编辑器不能插入图表。

## 契约与数据影响

无。复用后端已经接受的 `codeBlock` 节点和 `language` 属性及既有 Markdown 投影。

## 最小任务

1. 扩展现有代码块插入逻辑和共享 NodeView，复用 shadcn Tabs。
2. 验证各类型示例、插入、往返、撤销、切换、错误恢复和禁用行为。
3. 更新共享交付记录及 UI 规范。

## 验证结果

- Web `typecheck`、`lint`、`build` 通过；构建保留大 chunk 提示。
- `pnpm test src/components/business/markdown-editor.test.tsx src/components/business/markdown-copy.test.tsx src/features/requirements/requirement-detail-page.test.tsx`：3 文件 35 项通过，覆盖八类示例往返、选区/已有代码块插入、撤销/重做、切换不触发正文修改、禁用和阅读态隐藏源码。
- `PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test e2e/markdown-mermaid.spec.ts --workers=1` 对应 4 项在最终联合运行中均通过：1440/1280/1024 桌面视口的插入、真实图表渲染、错误恢复、Mock 保存/刷新重开及无可见重复源码；八类模板全部真实渲染。三档预览截图已人工核对。
- `markdown-body-resources.spec.ts` 1 项通过。额外执行的既有 `markdown-editing.spec.ts` 未通过：默认视口下图片初始宽度约 138px，原断言拖小 120px 后期望 18px，与组件已有最小宽度 48px 冲突；临时检查该边界后，还发现极小图片会被居中操作控件遮挡。此用例内普通代码块和表格步骤已走通，图片用例仍未闭环；没有保留对该测试或图片实现的修改。
- 变更代码、新增说明、迁移/交付说明、UI 规范的定向 Prettier 检查和新增进度条目格式检查通过；`spec.md` / `design.md` / `progress.json` 已核对 Git HEAD，同样存在历史格式问题，本轮仅追加补充而未全篇格式化。
- 默认 Playwright headless shell 未安装，本轮改用本机 Chrome。浏览器业务请求使用 Mock API，Mermaid 渲染使用真实前端依赖；未执行真实 API/数据库保存联调、Web 全量测试及生产验收。未提交、推送或部署。

## 2026-11-09 默认主题优化

共享 Mermaid 渲染器默认由 `neutral` 改为 Mermaid 12.2.0 已内置的 `redux-color` + `look: neo`，字体统一为 Inter/PingFang SC/Microsoft YaHei，主题字号 14px。保留官方主题的分类配色；不同图种的配色规则由主题决定，不承诺每个流程节点都自动着色。容器改为轻浅灰底、16px 内边距，移除外层边框并保留 SVG 等比缩放与横向溢出处理。

编辑预览、富文本 JSON 阅读及普通 Markdown 阅读共用此渲染器。已有源码与显式图表配置不重写，原生 Mermaid 的图表级主题覆盖优先级保持不变。按需加载、strict 安全模式、语法错误回退保持现有处理；不升级依赖，不添加主题选择器或节点/接口/存储字段。

本轮验证：Web typecheck、两个改动文件的 ESLint/Prettier、Markdown 编辑/复制单测 2 文件 25 项通过；真实 Mermaid + Mock API 浏览器 4 项通过，覆盖 1440/1280/1024 三档视口、源码/预览切换、错误修正、保存刷新重开、八种模板及 SVG 字体。八类图表截图已逐一查看。按样式调整验证例外，未执行 Web 全量测试及生产构建；未执行真实 API 保存联调或生产验收。本轮用户授权仅提交并推送本次主题改动，实际交付以 Git 记录为准。
