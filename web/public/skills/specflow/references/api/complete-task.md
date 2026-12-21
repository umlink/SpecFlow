# 完成本人任务

幂等业务写入。**首次完成必须提交 `checks`，包含 1～20 项实际检查，全部为 `passed`。** 恢复原请求时保持原参数。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/tasks/complete",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "taskId": "{{taskId}}",
    "expectedVersion": "{{taskVersion}}",
    "requirementVersion": "{{requirementVersion}}",
    "sources": "{{sources}}",
    "idempotencyKey": "{{idempotencyKey}}",
    "summary": "{{summary}}",
    "checks": "{{checks}}",
    "unverified": "{{unverified}}",
    "links": "{{links}}",
    "clientName": "SpecFlow"
  }
}
```

参数来源

- `taskVersion` 本次已核实的任务版本（含本轮状态写入的返回版本）；变化先比较差异。
- `requirementVersion / sources` 有关联需求时，取 data.requirement.requirement.version 和已实际读取采用的 PRD resourceId/contentRevision 数组；无关联才 requirementVersion=null、sources=[]，未采用 PRD 的空来源须已明确。
- `summary / checks / unverified / links` 首次完成须提交至少一项实际检查，全部通过。非必要缺口写入 unverified。
- `clientName` 固定为 SpecFlow，除非本次明确了其他真实客户端名。

## 调用前

交付审查后用一次[任务详情](get-task.md)核对任务、关联需求和目录，按[需求缓存](../cache.md)只补缺失或变化的 PRD。同一核对节点已有完整结果且期间无等待、写入、冲突或来源变化时直接复用。完成写入后的状态回读另算。仅登记既有交付时，将执行记录中的任务版本、需求版本及采用资料修订与本次读取逐项核对；版本变化时先比较差异，不能直接换用新版本提交旧结论。仅当前负责人、in_progress 任务与有效项目可写，须核实 complete_my_task 可用；expectedVersion/requirementVersion/sources 规则同 update-task-state。用户选择执行包含完成回写授权。涉及代码交付时沿用本次[引导词交付核对](get-project-coding-rules.md#交付判定)，不以方案指纹替代规则版本。回写前查询当前方案，核对仍为 ready、contextHash 和 revision 均与采用方案一致，并核对相关代码（含未提交改动）仍与已审基线一致。修订变化先比较正文；只有任务版本变化时核对归属、状态和变更字段。沿用仍有效的证据，对影响验收或实现的差异补审后再使用已核实版本。必要项缺证或失败时保留当前状态。回写摘要限交付结果、实际检查及影响验收的缺口。

## 请求字段

- `projectId` 必填 string (uuid)
- `taskId` 必填 string (uuid)
- `expectedVersion` 必填 integer，最小 0
- `requirementVersion` 可选 integer / null，最小 0；默认 `null`
- `sources` 可选 `array<object>`，最多项 100
- `sources[].resourceId` 必填 string (uuid)
- `sources[].contentRevision` 必填 integer，最小 0；不含最小值
- `idempotencyKey` 必填 string，正则 `^[\x21-\x7e]{1,64}$`
- `summary` 必填 string，最少字符 1；最多字符 4000
- `checks` 可选 `array<object>`，**首次完成必填**。仅接口结构允许省略，恢复时不得增删原检查项
- `checks[].name` 必填 string，最少字符 1；最多字符 200
- `checks[].command` 可选 string / null，最少字符 1；最多字符 1000；默认 `null`
- `checks[].status` 必填 string，枚举 "passed", "failed", "not_run"
- `checks[].result` 必填 string，最少字符 1；最多字符 1000
- `unverified` 可选 `array<string>`，最多项 20；默认 `[]`
- `links` 可选 `array<string (uri)>`，最多项 5；默认 `[]`
- `clientName` 可选 string，最少字符 1；最多字符 100

## 成功数据与后续操作

`data` 字段

- `task` object；字段：id, version, updatedAt, status, iterationId, blockedReason
- `commentId` string / null (uuid)
- `appliedVersion` integer
- `replayed` boolean

原子提交 done 和“编码助手完成记录”评论；summary/检查/未验证项按字面文本转义，不承载 Mermaid。首次完成时，服务端在事务内复核关联需求未取消且方案仍为 ready。检查来自客户端，宿主须核对所有必要验收项，禁止遗漏失败项或将其移到 unverified。返回 task/commentId/appliedVersion/replayed；task 仅含 id/version/updatedAt/status/iterationId/blockedReason；记录后回读 get-task，原操作成功与当前状态分别报告。不完成需求或迭代，不隐含提交代码/部署/工时。

## 失败与恢复

400 FIELD_VALIDATION 时核对 checks。必要项失败或未运行须先修复或补验。409 STATE_CONFLICT 时回读状态和方案，禁止仅为补录而自动开始任务。无平台用例时可提供实际仓库检查。

写前记录身份、原参、键及授权。已成功请求按原键原参恢复时不重新提交验收或重建记录，即使任务已完成或重开也要区分原回执与当前状态。结果未知按[恢复规则](../protocol.md#写入记录与恢复)在有效窗口最多重放一次原请求。冲突保留草稿并重读；成功后核对当前对象。
