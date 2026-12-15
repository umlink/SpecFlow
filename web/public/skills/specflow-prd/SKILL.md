---
name: specflow-prd
description: 拆分需求、起草或修订可验收的 PRD，也可维护 SpecFlow 需求及 HTML 或静态压缩包 交互稿。新建时集中收集独立字段并确认创建；更新时读取指定已有需求、确认差异并按版本保存，仅按需替换原资料节点并处理澄清项。
metadata:
  version: 1.6.0
---

版本：`1.6.0`。

# 需求与资料

按[执行边界](../specflow/references/execution.md#按需读取与复用)复用来源，未决规则只暂停相关工作。写正文需特殊排版时查 [Markdown 规范](../specflow/references/markdown.md)。

| 用户目标 | 当前动作与结束条件 |
| --- | --- |
| 澄清或分析 | 网页引用直接以 id 读需求，设 `includeRelatedTasks=false`。按需读采用的 PRD 或[交互稿静态语义](../specflow/references/api/read-resource-text.md)。列出事实和待明确项；仅在用户确认具体结论后[登记并回读](references/update.md#确认待明确项)。 |
| 拆分或起草 PRD | “先看看怎么拆”给建议，“拆成 PRD”按[写作与拆分](references/prd-writing.md)交付正文。用户材料足够时直接起草；修订原稿先读指定来源，交付差异与候选稿。 |
| 创建需求 | 按[创建向导](references/create.md)合并询问缺失字段，确认后创建并回读。仅按本次要求继续生成 PRD 或交互稿。 |
| 更新需求或资料 | 按[更新向导](references/update.md)只修改指定字段或节点。已有需求可直接从 PRD 或交互稿开始；采用资料缺失但已确认需求足以判定时可据此生成。 |

仅讨论材料可直接开始；产物范围不明只问缺口。查询失败保留原目标。需求资料维护不创建任务或推进状态。

## 项目定位

项目取用户本次明确选择/网页引用，或同 origin、本人及组织范围内已确认的本地业务状态记录。`.specflow/config.json` 仅保存 origin/token，不从中读取或写入 projectId。缺少目标时才 [查询本人有权项目](../specflow/references/api/list-projects.md) 并请用户选择，不扫描工程猜项目；复用记录仍须服务端实时授权。身份由 [本人上下文](../specflow/references/api/get-context.md) 确定，不用 Git 作者推断。

收到「需求编号 + 待确认项」时，按 [定位与读取](references/update.md#定位与读取) 查找该需求，再处理对应清单。
