# FE-12 审计日志与 CSV 导出（历史初版）

当前导出格式已由 [Excel 导出变更](excel-exports.md) 替换；下方保留原 CSV 实现及验证记录。列表筛选透传已由 [筛选闭环](excel-filter-parity.md) 补齐；下方“已知遗留”为当时记录。

## 目标与边界

在组织设置中加入「审计日志」页签，并在需求/任务/项目工时三个页面提供 CSV 导出。关联 REQ-016 / AC-057、AC-058、AC-059、AC-072、AC-095。

不含：平台侧审计（仅平台管理员可见，属平台管理页）、导出任务中心或异步下载（服务端为同步流式响应）、导出列选择。

## 行为与验收

- 审计日志（组织设置第四个页签，Owner/Admin）：
  - 列表显示时间、动作、对象（类型 + id 前 8 位）、结果（成功/失败）、操作者；操作者为本人时显示「姓名（你）」，无操作者显示「系统」。
  - 筛选：动作（精确匹配，前端限制字符集）、开始/结束时间（datetime-local，提交时转 ISO）；结束早于开始被前端拦下。
  - 游标分页「加载更多」，页脚 `共 N 条 · 已加载 M 条`；空结果与加载失败分别给说明与重试。
  - 页首说明记录范围（登录、成员与角色、归档恢复、需求任务删除取消、迭代关闭、工时变更、AI 配置、附件删除）与 180 天保留期，并说明平台日志不在此页。
- CSV 导出：
  - 需求列表、任务列表、项目工时页各一个导出按钮；工时导出带当前日期区间（服务端要求 startDate/endDate）。
  - 通过带 Bearer 的请求取回 `text/csv`，再用 Blob + 临时链接触发下载，文件名分别为 `tasks.csv`、`requirements.csv`、`time-entries.csv`。
  - 失败不静默：403 显示「当前角色无权导出该内容。」，其他错误显示服务端消息；导出期间按钮显示加载态。
  - 服务端负责公式注入防护、5 MiB 上限与实时分批一致性，前端只负责取回与落盘。

## 契约与数据影响

无契约变更。使用既有 `GET /tenants/:tenantId/audit-logs` 与 `GET /tenants/:tenantId/projects/:projectId/exports/{tasks,requirements,time-entries}.csv`。前端新增 `features/audit`（schemas/api/queries/面板/测试）与 `features/exports`（api/按钮/测试）；设置页新增 `audit` 页签；任务、需求、项目工时页头部接入导出按钮。

## 验证结果

- `pnpm typecheck`、`eslint`（改动范围）、`prettier --check`：通过。
- 单元测试：audit 3/3、exports 3/3；回归 settings 13、tasks 12、requirements 10、timesheets 11、risks 5、reports 10、notifications 7、projects 10、iterations 15、workbench 10、`src/lib` 19 全部通过。
- `pnpm build`：通过。
- 真实联调（真实后端 + 远程 MySQL）：
  - 审计页读到 29 条真实记录（含 `member.role`、`invitation.accept`、`tenant.settings`、`task.update`、`requirement.move_iteration` 等），首屏 20 条并按游标加载；按动作 `member.role` 筛选后剩 2 条。
  - 任务 CSV：`tasks.csv` 22 行 6.5 KB，表头含 `id,projectId,title,status,priority,...`；需求 CSV 6 行 1.2 KB；工时 CSV 表头正确、无数据行（当前库 `time_entries` 为空，区间内无记录）。三个文件均带 UTF-8 BOM，Excel 中文不乱码。

## 已知遗留

- 导出按项目全量导出，**未带上列表当前的筛选条件**（任务/需求的状态、迭代、负责人等）。服务端接口支持同款筛选，页面暂未透传，等列表筛选稳定后再接。
- 审计页的操作者只显示姓名（本人）或 id 前 8 位，未做成员姓名批量解析（接口只返回 actorId）。
- 对象列不提供跳转：`objectId` 与需求/任务/项目的对应关系未在契约中给出类型化映射。
