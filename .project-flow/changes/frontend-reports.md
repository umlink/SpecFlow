# FE-09 项目「周报」页（生成入口、历史与详情）

## 目标与边界

启用项目工作区最后一个未开放页签「周报」：按日期区间手动生成、历史列表、报告详情（系统统计 + Markdown 正文）、复制与删除。关联 REQ-006 / AC-016、AC-017、AC-018、AC-073、AC-083、AC-085、AC-096、AC-097；行为规则遵循 B-06、B-07，输入范围按 B-10。

本轮不含：定时/自动生成（规格明确无定时）、周报的组织级模板与能力配置（属「设置 → AI」，未开发）、把报告推送到邮件或 IM（v1 仅站内）。风险建议与需求拆解不在本轮。

**运行前提**：AI 周报能力必须在组织设置中开启并绑定提供商与模型。当前开发库 `GET /ai/availability` 三项能力均为 `available: false`、`reason: AI_DISABLED`，因此仓库内只能验收「生成入口按能力不可用禁用并说明」与空历史，真实生成与报告详情没有真实数据证据，仅由单元测试（夹具）覆盖。

## 行为与验收

- 页签：`projectTabs` 中 `reports` 由 `path: null` 改为 `reports`，路由 `/projects/:projectId/reports` 与 `/reports/:reportId` 懒加载启用。至此项目 8 个页签全部开放，`ProjectTabNav` 中「尚未开放」的占位分支随之移除（不再有 `path: null` 的页签）。
- 能力门禁：读取 `GET /ai/availability`，`weekly_report` 不可用时「生成周报」按钮禁用，并说明原因（`AI_DISABLED`、`AI_FEATURE_DISABLED`、`AI_NOT_CONFIGURED` 分别给出对应文案，其余按原因代码提示）；项目归档时同样禁用并说明。历史与详情不受 AI 状态影响，仍可查看与复制。
- 生成（AC-016、AC-018、AC-097）：
  - 区间默认本周一至今天（按租户时区，取自 `GET .../time-policy` 的 `today`），可选历史区间，不能早于开始日期、不能包含未来日期。
  - 提交携带 `Idempotency-Key`；同一区间的重复提交复用同一 key，服务端按幂等重放而非重复生成；改动区间后重新生成新 key。
  - 结果为 `empty` 时显示服务端消息（区间无进展、无投入且无规则风险时明确「暂无可报告内容」），不写历史、不调用模型。
  - 结果为 `processing`（202）时按请求标识回查，最多 10 次、每次 3 秒；仍在处理则提示稍后刷新历史，不伪造进度条或假百分比。
  - `success` 携带报告 id，成功后失效历史查询并跳转详情；`failed` 显示错误码，`invalid` 提示结果已失效（权限、能力或配置变化）需重新发起。
  - HTTP 错误按业务码翻译：`AI_DISABLED`(1602)、`AI_FEATURE_DISABLED`(1604)、`AI_NOT_CONFIGURED`(1607)、`AI_QUOTA_EXCEEDED`(1611)、`AI_TIMEOUT`(1622) 等给出可执行的中文说明，而不是服务端的通用英文文案。
- 历史列表（AC-017）：按区间、生成时间（按报告时区）、生成人、提供商与模型展示，标注「需人工核对」；游标分页「加载更多」，页脚 `共 N 份 · 已加载 M 份`；空态说明报告为项目共享聚合、不含个人工时明细。
- 详情（AC-017）：
  - 头部显示区间、生成人与生成时间、模型、「需人工核对」徽标。
  - 系统统计区标注「生成时刻冻结」，含任务与需求的区间完成/重开/仍进行中/仍阻塞/历史不足五项、区间投入工时（合计/任务/非任务/已取消，非任务工时标明「无任务也计入」）、任务累计偏差（有效任务数、预估/实际、偏差或不适用）、当前规则风险计数与阈值口径，并标明过载不含成员明细、未外发工时聚合时不显示推测值。
  - 正文用共享 `MarkdownPreview`（GFM + sanitize）渲染，标注「AI 生成，需人工核对；数字以系统统计为准」。
  - 「复制 Markdown」写入剪贴板，失败时提示手动复制（不静默失败）。
  - 删除：仅创建者或项目负责人可见，二次确认后携带 `Idempotency-Key` 删除，成功后返回列表；不可删除时说明原因。

## 契约与数据影响

无契约变更。使用既有 `GET/POST/DELETE .../weekly-reports`、`POST .../weekly-report-requests`、`GET .../weekly-report-requests/:id`、`GET /tenants/:id/ai/availability`。前端新增 `features/reports`（schemas/api/queries/format/列表页/详情页/生成对话框/测试）与 `features/ai/availability.ts`（AI 能力可用性的最小读取，供后续 AI 页面复用）；`lib/paths.ts` 增加 `report`；`app/navigation.ts` 启用 reports 页签；`app/router.tsx` 增加两条路由；`projects/project-workspace-layout.tsx` 移除已无用的禁用页签分支。

## 最小任务

- reports schemas/api/queries/format（本切片）
- 生成对话框（区间校验、幂等键、结果四态与轮询回查）
- 历史列表页、详情页（统计区 + Markdown + 复制 + 删除）
- AI 可用性读取；paths/router/navigation/layout 接入
- 单元测试 10 项（列表 6：历史行、跳转、能力不可用禁用、历史仍可见、能力可用时打开对话框并带默认区间、空态；详情 4：统计与正文、复制、创建者删除、非创建者不可删）
- 文档更新（本文件、AGENTS.md 范围）

## 验证结果

- `pnpm typecheck`：通过。
- `eslint src/features/reports src/features/ai src/app src/lib/paths.ts src/features/projects/project-workspace-layout.tsx`：通过（0 error / 0 warning）；`prettier --check` 改动文件通过。
- 单元测试：`src/features/reports` 10/10。
- `pnpm build`：通过，产出 `weekly-report-list-page-*.js` 9.95 kB、`weekly-report-detail-page-*.js` 7.74 kB。
- 真实联调（浏览器 + 真实后端 + 远程 MySQL）：项目页签「周报」已成为可点击链接并正确高亮；页面显示「AI 周报当前不可用 / 组织尚未启用 AI 能力，请在「设置 → AI」中开启并绑定模型后再生成周报」；「生成周报」为禁用态；历史为空态「还没有周报」。无页面异常。
- 未执行/无法验证：**真实生成与真实报告详情未验证**——开发库未配置 AI 提供商（`AI_DISABLED`），生成接口实测返回 409/1602。详情页的统计渲染、复制、删除与权限分支仅由单元测试夹具覆盖，未取得真实报告数据证据。`pnpm test` 全量单次运行仍受当前环境 vitest worker 超时限制，按目录分批运行。

## 已知遗留

- 生成对话框在 `processing` 状态采用有限轮询（10 次 × 3 秒）；若模型耗时超过 30 秒仍未完成，页面提示用户稍后刷新历史，不做后台续查（设计明确不设独立任务中心）。
- 报告详情的「去重历史」与按请求标识回查入口只在生成流程内使用，没有独立的请求查询页。
