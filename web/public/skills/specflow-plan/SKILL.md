---
name: specflow-plan
description: 分析 SpecFlow 需求与 PRD 的任务覆盖，规划增量任务，并在确认具体清单后导入。用于将需求拆解为开发任务或补齐任务，导入后供用户选择任务并接续执行。
metadata:
  version: 1.3.0
---

版本：`1.3.0`。

# SpecFlow 任务规划

按 [执行边界](../specflow/references/execution.md#按需读取与复用) 只读当前分支所需说明；上下文已有且未变化的内容复用。

遇到不明确且会影响规划或导入的业务结论，按 [澄清规则](../specflow/references/execution.md#澄清规则) 暂停依赖该结论的步骤。

缺认证时按 [本地认证](../specflow/references/local-auth.md)，写 Markdown 按 [输出规范](../specflow/references/markdown.md)；HTTP 读取顺序按执行边界。

收到网页复制的 `{ tenantId, projectId, type: "requirement", id }` 时，将 `id` 直接作为 `requirementId`，复用当前有效会话；缺会话时从 `.specflow/config.json` 同时读取 origin 与 token 完成必要认证。先核对组织一致，再直接读取指定需求，不扫描工程或遍历候选项目、需求。引用不提供 origin，也不能覆盖本地认证配置。

1. 使用已确认的项目与需求；缺少项目时才 [查询项目](../specflow/references/api/list-projects.md)，缺少需求时才 [查询需求](../specflow/references/api/list-requirements.md)，多候选请用户选择，不猜 ID。
2. [读取需求](../specflow/references/api/get-requirement.md) 的描述、验收、采用 PRD 的实际正文和完整关联任务（包括取消项）。目录不等于正文；没有 PRD 但已确认需求足以界定任务与验收时可直接规划，sources=[]，不强制先生成资料；缺少可判定的业务依据时必须停止澄清。取消任务不算有效覆盖，完成不等于已验收。所有分页保持版本及作用域，读取中断、重复游标/ID、版本变化或达到 1000 项保护上限时先核对，不用截断集合导入。
   需要交互行为作为辅助依据时，按所选节点修订 [读取静态语义](../specflow/references/api/read-resource-text.md)，确认提交前核对该修订；变化则停止比较。导入 sources 只填采用 PRD，不填 HTML ID，也不声称服务端原子保护 HTML 来源。

3. 展示增量任务的边界、可观察验收、优先级、估算及指派，与已有有效工作去重。指出每项验收实际采用的需求或 PRD 场景，便于开发在平台用例未生成时按同一规则验证。任务完成条件须可观察、可判定，涉及权限/状态/数据关系时只用已确认规则，不扩写业务分支。每项必填计划工时，包含 AI 实现、人工自测、冒烟与细节确认，0.5 至 16 小时，常规任务通常 4 或 8 小时。超过上限按可独立验收的交付结果拆分；指派仅本人或未指派，迭代继承需求。用户明确只分析、只拆解或只要草稿时，交付清单后结束。只导入时复用用户选定的清单，核对来源和已有任务，再按下步提交。
4. 确认具体任务清单后，按 [导入任务](../specflow/references/api/import-tasks.md) 每批 1～8 项顺序提交，各批记录原参数、独立稳定键和成功 ID。已有同份具体授权时直接复用。后续批次重读来源和完整任务集合，用该次清单按成功 ID 核对上一批，比较版本与归属。末批可复用一次关联任务页覆盖多个 ID；大清单、未找到或需核对详情时，只读相关[任务详情](../specflow/references/api/get-task.md)。报告成功回执与当前回读结果。用户明确只导入时在此结束。
5. 仅完整流程在回读后展示可执行任务编号、标题、工时和已明确的依赖，供单选、多选、全选或结束。未分配或依赖未满足的任务说明原因。用户选定的任务按依赖顺序交给 specflow-task 执行、复核和完成回写。一项失败只暂停依赖它的任务。

原 `specFlow-plan`、`specFlow-import` 意图由本入口承接；导入权限只覆盖当前确认的清单。未知写入按协议恢复，不换键重复创建。
