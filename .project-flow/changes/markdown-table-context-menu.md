# 表格就近操作菜单

状态：已实现并完成定向验证（2026-11-07）。

## 目标与边界

对应 AC-066、NFR-014 的共享编辑器体验增强：光标进入表格单元格后显示就近的「表格操作」入口，复用现有行列插入、删除及整表删除命令，保留工具栏入口。无新节点、依赖、接口或数据结构。

## 行为与验收

- 单元格内显示紧凑入口，点击展开上/下插入行、左/右插入列、删除当前行/列及删除表格。工具栏与就近入口共用操作实现，各命令单独计算可用性。
- 仅可编辑且当前焦点在表格或其菜单内时显示；普通段落、阅读态、禁用编辑器和离开当前编辑器时隐藏。
- 打开菜单保持选区，操作作用于当前表格；切换表格后跟随当前表格。内层滚动、视口边缘及全屏编辑时保持可访问，离屏单元格的入口隐藏。
- 支持键盘打开、导航和 Escape 关闭；增删支持既有撤销/重做；JSON 与 Markdown 保存/重开沿用现有链路。

## 契约与数据影响

无。使用已安装的 TipTap React BubbleMenu（与已锁定 TipTap 同版本）和现有 shadcn DropdownMenu，不调整依赖声明。

## 最小任务

1. 复用并调整表格菜单以支持就近入口，接入 BubbleMenu。
2. 验证选区、行列操作、焦点/滚动、全屏及保存重开。
3. 同步 UI 规范、交付状态与进度。

## 验证结果

- Web `typecheck`、`lint`、`build` 通过；构建仍有大 chunk 提示。
- `pnpm test src/components/business/markdown-editor.test.tsx src/components/business/markdown-copy.test.tsx src/features/requirements/requirement-detail-page.test.tsx`：3 文件 35 项通过。
- `PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test e2e/markdown-table-context-menu.spec.ts e2e/markdown-mermaid.spec.ts --workers=1`：2 文件 8 项通过。表格 4 项覆盖 1440/1280/1024 视口下的四向插入、删除行列/整表、选区和内容保持、撤销/重做、键盘与 Escape、菜单定位、Mock 保存刷新重开和阅读态无入口；另覆盖切换表格、滚动离屏/回到视口、打开菜单时滚动关闭、全屏编辑及焦点移出隐藏。Mermaid 4 项回归通过。
- 三档菜单截图已核对；修改代码、UI 规范、共享交付记录和新增变更说明通过 Prettier 检查，新增进度条目单独验证格式并保留其他历史记录原格式。
- 业务请求使用 Mock API，编辑器与菜单为真实前端实现；未执行真实 API/数据库保存联调、全量 Web 回归和生产验收。开发页出现的既有路由/按钮语义日志来自其他组件，本轮未扩大修复范围。按本轮用户授权提交到本地 Git，未推送或部署。
