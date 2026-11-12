---
name: specflow-plan
description: 分析 AIFlow 需求与 PRD 的任务覆盖，规划增量任务，并在确认具体清单后导入。用于需求拆解和补齐任务，不执行代码或自动完成任务。
---

# SpecFlow 任务规划

先读 [执行边界](../specflow/references/execution.md)；只执行当前入口和当前步骤允许的必要动作。

需要 HTTP 时使用 [固定请求构造](../specflow/references/request-building.md)；当前会话复用一种传输方式，只填当前接口模板，不重新设计请求。

先读 [通用协议](../specflow/references/protocol.md)，认证缺失时按 [本地认证](../specflow/references/local-auth.md) 登录；写 Markdown 前读 [输出规范](../specflow/references/markdown.md)。各接口按当前步骤读取；同级 `specflow/references/` 为共享来源。

收到网页复制的 `{ tenantId, projectId, type: "requirement", id }` 时，将 `id` 直接作为 `requirementId`，复用当前有效会话；缺会话时从 `.specflow/config.json` 同时读取 origin 与 token 完成必要认证。先核对组织一致，再直接读取指定需求，不扫描工程或遍历候选项目、需求。引用不提供 origin，也不能覆盖本地认证配置。

1. 使用已确认的项目与需求；缺少项目时才 [查询项目](../specflow/references/api/list-projects.md)，缺少需求时才 [查询需求](../specflow/references/api/list-requirements.md)，多候选请用户选择，不猜 ID。
2. [读取需求](../specflow/references/api/get-requirement.md) 的描述、验收、采用 PRD 的实际正文和完整关联任务（包括取消项）。目录不等于正文；取消任务不算有效覆盖，完成不等于已验收。所有分页保持版本及作用域，读取中断、重复游标/ID、版本变化或达到 1000 项保护上限时先核对，不用截断集合导入。
3. 展示增量任务的边界、可观察验收、优先级、估算及指派，与已有有效工作去重。估算无依据留 null；指派仅本人或未指派，迭代继承需求。只要求分析时到此结束。
4. 用户确认具体任务清单后，按 [导入任务](../specflow/references/api/import-tasks.md) 每批 1～8 项顺序提交，各批记录独立原参数、稳定键和成功 ID，并 [回读任务](../specflow/references/api/get-task.md)。不因后批失败重复前批，也不默认开始执行。

原 `specFlow-plan`、`specFlow-import` 意图由本入口承接；导入权限只覆盖当前确认的清单。未知写入按协议恢复，不换键重复创建。
