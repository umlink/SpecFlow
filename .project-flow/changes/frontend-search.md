# FE-13 全局搜索（命令面板与结果页）

## 目标与边界

提供侧栏「搜索」入口、`Ctrl/Cmd + K` 命令面板与搜索结果页。关联 REQ-013 / AC-046、AC-047、AC-048。

不含：搜索历史、最近访问、跨组织搜索、搜索建议/纠错；结果页不做「按项目筛选」（接口未提供该维度）。

## 行为与验收

- 命令面板：侧栏「搜索」按钮或 `Ctrl/Cmd + K` 打开/关闭；输入 250ms 防抖后请求，取前 8 条。
  - `↑/↓` 移动高亮（鼠标悬停同步），`Enter` 打开高亮项；无高亮项但有输入时回车跳到结果页。
  - 空输入提示搜索范围（当前组织中有权项目）；加载用骨架；失败、无结果分别给文案。
  - 底部「查看全部结果」携带关键词跳到结果页。
- 结果页 `/organizations/:tenantId/search?q=&type=`：
  - 关键词与类型（需求/任务/评论）写入 URL；页头显示总数与服务端命中的检索模式（全文检索/编码精确匹配/模糊匹配）。
  - 游标分页，「加载更多」按 `pageInfo.nextCursor` 续取，页脚 `共 N 条 · 已加载 M 条`。
  - 结果行显示业务编码、标题、类型、项目名、中文状态与摘要；点击进入对应任务/需求详情（评论命中落到其所属文档）。
  - 无关键词时不发请求并提示输入；检索超时（504）提示缩小关键词范围。
- 权限：结果完全由服务端按当前组织与项目成员资格过滤，前端不做本地过滤，也不缓存跨组织数据。

## 契约与数据影响

无契约变更。使用既有 `GET /tenants/:tenantId/search`（操作名 `searchWorkspace`，游标分页 `cursor`/`limit`）。前端新增 `features/search`（schemas/api/queries/命令面板/侧栏入口/结果页/测试）；`lib/paths.ts` 增加 `search`；路由新增 `/organizations/:tenantId/search`；工作区侧栏在「项目」之后接入搜索入口。

## 验证结果

- `pnpm typecheck`、`eslint`（改动范围，`--max-warnings 0`）、`prettier --check`：通过。
- 单元测试：search 5/5（列表渲染、跳转任务详情、URL 类型筛选透传、空关键词不发请求、空结果）；回归 settings 13、audit 3、exports 3、risks 5、reports 10、notifications 7、projects 10、tasks 12、iterations 15、requirements 10、workbench 10、timesheets 11。
- `pnpm build`：通过，`search-page` chunk 5.24 kB。
- 真实联调（真实后端 + 远程 MySQL）：`Ctrl/Cmd + K` 打开面板，输入「看板」返回 4 条（3 个任务 + 1 个需求），首条为 `DEMO-T-8 看板空状态与加载骨架`；回车直达该任务详情；结果页显示「共 4 条 · 全文检索」并列出同样 4 条。无控制台错误。

## 已知遗留

- 首版用 `offset` 请求导致 400，已改为接口实际要求的游标分页；记录在此避免重复踩坑。
- 结果页无「按项目筛选」；服务端 `search` 接口只接受 `q`/`type`/游标。
- 命令面板固定取 8 条，不做「最近搜索」记忆（无持久化，避免存用户搜索词）。
