---
name: specflow-task
description: 在目标仓库执行本人 AIFlow 任务，保存独立技术方案、开始任务、修改代码并验证，确认交付后回写完成。查询任务或仅验证时保持相应只读边界。
---

# SpecFlow 本人任务

先读 [执行边界](../specflow/references/execution.md)；只执行当前入口和当前步骤允许的必要动作。

需要 HTTP 时使用 [固定请求构造](../specflow/references/request-building.md)；当前会话复用一种传输方式，只填当前接口模板，不重新设计请求。

先读 [通用协议](../specflow/references/protocol.md)，缺少认证时读 [本地认证](../specflow/references/local-auth.md)，编写方案前读 [Markdown/Mermaid 规范](../specflow/references/markdown.md)。接口说明和共享规范在同级 `specflow/references/`。

网页“复制给 AI”的 `{ tenantId, projectId, type: "task", id }` 直接映射 `id → taskId`。平台与 PAT 只取当前项目 `.specflow/config.json`，有效会话直接复用，缺会话但配置完整时按本地认证完成两个请求。校验引用组织与当前身份一致后定位任务，不再查询项目候选或本人任务列表；仅在配置缺失/无效时提示粘贴网页完整接入 JSON。

1. 明确任务时直接读取；未选任务时才按需 [查询项目](../specflow/references/api/list-projects.md) 与 [本人任务](../specflow/references/api/list-my-tasks.md)。仅查询不授权执行，现成授权不覆盖全部候选，不自动轮询新任务。
2. 先 [查询技术方案](../specflow/references/api/get-technical-plan.md) 记录 `contextHash`，再 [读取任务](../specflow/references/api/get-task.md)，保持 `includeRelatedTasks=false`；直接消费响应中已有的关联需求和资料，仅补读缺失的采用 PRD 正文。核对本人负责人、可用动作、目标仓库与当前 AGENTS.md，进入实现前才定位相关代码。按需要才读取评论或状态历史，不为单任务加载全量关联任务。
3. 每个任务各形成一份 `bodyMd`：目标边界、真实代码与复用点、受影响模块、步骤、接口/兼容、验证、风险和真正未决问题。missing/stale 必须更新，ready 也核对本地代码；调研任务说明产出，不编造代码改动。
4. 设计后再次查询方案指纹，与读取来源前一致才按 [保存方案](../specflow/references/api/save-technical-plan.md) 提交并回读 `ready` 及实际正文。变化则重新读取/设计。已授权执行任务包含方案保存，无额外方案审批。
5. 保存会递增任务版本，重读最新任务后按 [更新状态](../specflow/references/api/update-task-state.md) 置 `in_progress`，再修改代码；已进行中也核对方案。业务指纹不能代替本地代码核对。
6. 执行仓库要求的实际检查，区分通过/失败/未运行/无法验证；展示交付摘要、证据和未验证项。仅验证时不写平台；确认具体完成内容后按 [完成任务](../specflow/references/api/complete-task.md) 回写，再读取当前任务。检查通过不自动完成，记录为客户端自报。

本入口承接原任务 `apply → verify → finish` 连续流程；不要求用户逐个输入旧意图。未经授权不提交/推送代码、部署或补记工时；完成任务不完成需求或迭代。
