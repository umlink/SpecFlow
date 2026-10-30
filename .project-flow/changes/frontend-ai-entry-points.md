# FE-15 需求拆解与风险建议入口

当前状态提示（2026-10-30）：此文保留初版入口范围与当轮验证；需求拆解现已由 [综合评估增量](requirement-breakdown-context.md) 覆盖，包含手选 PRD、交互稿静态信息、已有任务、覆盖评估及 0–8 草稿。原“只有简述输入”的行为不作为当前规格；真实模型证据仍单列，用户测试反馈不转换为未执行的自动验收。

## 目标与边界

把 AI 的两项业务能力接到已有页面：需求详情的「AI 拆解」与风险页每行的「AI 建议」。关联 REQ-005 / AC-013、AC-014、AC-015、AC-085、AC-086、AC-087，REQ-007 / AC-021、AC-034。

不含：周报生成（已在前一轮实现）、提示词虚拟预览、拆解结果的字段级编辑（草稿只可勾选，标题与估算按模型建议创建）。

## 行为与验收

- 能力门禁：两个入口都读 `GET /ai/availability`。不可用时按钮禁用并在 `title` 与提示里给出原因（`AI_DISABLED`、`AI_FEATURE_DISABLED`、`AI_NOT_CONFIGURED`、`AI_QUOTA_EXCEEDED`），不做「点了才报错」。
- 需求拆解：
  - 仅在需求详情、非编辑态、非归档时出现；点击打开对话框，按需求当前版本发起 `POST breakdown-requests`（携带 `Idempotency-Key`）。
  - 成功返回 2–8 条草稿，默认全选，可逐条取消；每条显示标题、描述摘要、优先级与预估工时。
  - 「确认创建 N 个任务」调用 `POST confirm-breakdown`（同一请求 id + 源版本），成功后提示创建数量、清空草稿，并失效需求、任务与概览查询。
  - `PROCESSING` 提示稍后重试；源内容已变化（1012）提示刷新后重拆；AI 错误码按业务码翻译。
- 风险建议：
  - 每行提供「AI 建议」按钮，带风险类型、subjectId 与本次风险数据的 `dataAsOf`；`project_due` 不传 subjectId（服务端要求）。
  - 工时类风险（`overtime`、`overload`）在组织未允许工时聚合外发时禁用，并说明「规则风险仍然有效」。
  - 建议以对话框文字展示：优先级、风险解释、建议动作列表、排期依据、待确认问题；标注建议基于的数据时刻，提示数据变化后重新请求。
  - 明确不提供「自动采纳」按钮，AI 不改任务或排期。

## 契约与数据影响

无契约变更。使用既有 `POST .../breakdown-requests`、`POST .../confirm-breakdown`、`POST .../risk-advice-requests`。前端在 `features/ai` 增加拆解与建议的接口封装与 schema；`features/requirements/breakdown-button.tsx` 与 `features/risks/risk-advice-button.tsx` 为入口组件；风险页新增「建议」列，需求详情操作区新增按钮。

## 验证结果

- `pnpm typecheck`、`eslint`（改动范围，`--max-warnings 0`）、`prettier --check`：通过。
- 单元测试：全量分模块回归通过（ai 2、risks 5、requirements 10、settings 13、audit 3、exports 3、search 5、reports 10、notifications 7、projects 10、tasks 12、iterations 15、workbench 10、timesheets 11、`src/lib` 19）。
- `pnpm build`：通过。
- 真实联调（真实后端，AI 未配置）：风险页 4 行各出现「AI 建议」按钮且为禁用态，提示「组织尚未启用 AI 能力，请联系管理员在设置中开启。」；需求详情出现「AI 拆解」按钮且禁用，提示同因。无页面异常。

## 已知遗留

- **真实生成未验证**：组织未配置 AI 提供商与加密密钥，`breakdown-requests` 与 `risk-advice-requests` 会返回 409/1602。拆解勾选创建、建议渲染、源版本变化后的失效提示都只有代码与单元测试路径，缺真实数据证据。
- 草稿不可编辑：若模型给出的标题或估算不合适，只能取消勾选后另行手工创建任务；字段级编辑待评估。
