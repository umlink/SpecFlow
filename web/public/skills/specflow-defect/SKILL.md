---
name: specflow-defect
description: 查询和修复本人 AIFlow 缺陷，读取复现资料、更新处理状态、验证并确认回写修复证据。修复后等待网页人工复测，不代替人工关闭缺陷。
---

# SpecFlow 本人缺陷

先读 [执行边界](../specflow/references/execution.md)；只执行当前入口和当前步骤允许的必要动作。

需要 HTTP 时使用 [固定请求构造](../specflow/references/request-building.md)；当前会话复用一种传输方式，只填当前接口模板，不重新设计请求。

先读 [通用协议](../specflow/references/protocol.md)，缺少认证时读 [本地认证](../specflow/references/local-auth.md)。正文生成使用 [Markdown 规范](../specflow/references/markdown.md)，接口按需读取同级 `specflow/references/api/`。

网页“复制给 AI”的 `{ tenantId, projectId, type: "defect", id }` 直接映射 `id → defectId`；origin 与 PAT 只取当前项目 `.specflow/config.json`。复用有效会话，配置完整但缺会话时按本地认证执行两个请求，核对引用组织；目标完整时不再查询项目候选，配置缺失/无效才提示粘贴整份接入 JSON。

1. 明确对象则 [直接读取详情](../specflow/references/api/get-defect.md)；问“我的待修缺陷”而未选对象时，直接 [跨本人有权活动项目查询](../specflow/references/api/list-my-defects.md)，不用先选项目。tenantId 如有须与本人组织一致；查询不授权自动处理全部候选。
2. 核对当前仍分配本人、仓库关系、描述/复现/预期/实际/环境、关联需求任务、来源失败快照及最新修复证据。只处理已授权的有限范围；未读取或未复现部分如实说明。
3. reported/reopened 明确开始后按 [更新状态](../specflow/references/api/update-defect-state.md) 置处理中，已处理中不重复写。待设计先有真实产品决定。
4. 在目标仓库复现、修复并执行实际检查，保留当前 AGENTS.md 的规则。检查枚举仅 `passed/failed/skipped/unknown`；有实际检查且全部通过才用 `fix_available`，否则 `not_fixed`，保留当前处理状态。
5. 展示交付与证据，经确认按 [报告缺陷修复](../specflow/references/api/report-defect-fix.md) 回写并读取当前详情。检查通过不自动提交，报告修复不联动完成任务/需求/迭代。

缺陷关闭由网页人工复测执行；不提交 `closed`、不以其他凭据绕过。未经授权不提交/推送代码、部署或补记工时。
