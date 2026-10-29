# FE-14 AI 设置（总览、提供商、能力、用量）

## 目标与边界

提供组织级 AI 配置页，使需求拆解、周报与风险建议具备可配置的模型入口。关联 REQ-009 / AC-024、AC-025、AC-026、AC-035、AC-036、AC-037、AC-085、AC-087、AC-091、AC-094、AC-097。

不含：提示词的虚拟预览（`POST /ai/features/:feature/preview` 未接，接口返回虚拟数据、不调模型）、需求拆解与风险建议的业务入口（另一次提交）、平台级模型白名单维护。

## 行为与验收

- 入口：组织设置页头「AI 设置」按钮进入 `/organizations/:tenantId/ai`；仅 Owner/Admin 可读改，普通成员看到「仅组织管理员可配置」说明，不引导到无权限页面。
- 四个页签写入 URL `?tab=`：
  - **总览**：AI 总开关、允许工时聚合外发、月度 token 上限（0 表示禁止新调用），带版本乐观锁保存；下方按能力列出「可用/不可用」与服务端原因代码（如 `AI_DISABLED`）。
  - **提供商**：列表显示名称、Base URL、是否有密钥、启用状态、非加密连接标记、超时、被哪些能力使用；支持添加（名称/Base URL/API Key/超时）、启用或停用、删除（二次确认，被绑定会被服务端拒绝）、测试连接（指定模型，结果就地显示成功延迟或失败原因，测试计入用量）。
  - **能力**：三项能力各一张卡，可改启用、绑定提供商、模型标识、最大输出 token、温度（可空）；业务提示词文本框默认填入当前生效模板，展示可用变量与只读约束，支持「恢复默认」（填回内置正文，需保存才生效）。
  - **用量与配额**：本月上限、已用、预计剩余，以及按能力（含连接测试）的调用/尝试次数、成功率、实际与估算 token；明确「在途请求可能超额，不作为金额硬封顶」。
- 安全：API Key 输入为空时表示保留原值（更新时不发送空密钥）；密钥不以明文回显（接口只返回 `hasApiKey`）；写操作按契约携带 `Idempotency-Key`。

## 契约与数据影响

无契约变更。使用既有 `GET/PATCH /ai/settings`、`GET/POST/PATCH/DELETE /ai/providers`、`POST /ai/connection-tests`、`GET/PATCH /ai/features/:feature`、`GET /ai/features/:feature/template`、`GET /ai/usage`、`GET /ai/availability`。前端新增 `features/ai`（schemas/api/queries/总览/提供商/能力/用量/设置页/测试）；`lib/paths.ts` 增加 `ai`；路由新增 `/organizations/:tenantId/ai`；设置页加入口链接。

## 验证结果

- `pnpm typecheck`、`eslint`（改动范围，`--max-warnings 0`）、`prettier --check`：通过。
- 单元测试：ai 2/2（总览按能力显示不可用原因、总开关保存带版本）；回归 settings 13、audit 3、exports 3、search 5、risks 5、reports 10、notifications 7、projects 10、tasks 12、iterations 15、requirements 10、workbench 10、timesheets 11。
- `pnpm build`：通过，`ai-settings-page` chunk 27.00 kB（gzip 8.09 kB）。
- 真实联调（真实后端 + 远程 MySQL，当前组织 AI 未配置）：总览读到总开关关闭、配额 1,000,000、三项能力均为「不可用 / AI_DISABLED」；提供商页显示空态并可打开添加对话框；能力页三张卡渲染成功、内置提示词已填充（395 字符）；用量页显示 2026-10、已用 0、剩余 1,000,000。无控制台错误。

## 已知遗留

- **无法验证真实保存与调用**：服务端未配置 AI 提供商与 `AI_ENCRYPTION_KEY`，创建提供商与测试连接会在服务端失败（预期错误路径已做展示），因此「提供商 CRUD 成功路径、连接测试成功、能力保存生效、拆解/周报/建议实际生成」都没有真实数据证据，仅单元测试与错误路径覆盖。
- 提示词虚拟预览未接（需要 `POST /ai/features/:feature/preview`，接口返回虚拟数据、不计用量）。
- 温度与最大输出 token 采用失焦保存，与提示词的显式「保存提示词」按钮并存；这是为减少长表单提交次数做的取舍，界面上已在字段旁说明。
