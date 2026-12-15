# 保存本人任务技术方案

幂等业务写入。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/tasks/technical-plan",
  "auth": "developer",
  "format": "json",
  "body": {
    "version": "{{planTaskVersion}}",
    "contextHash": "{{contextHash}}",
    "bodyMd": "{{bodyMd}}",
    "projectId": "{{projectId}}",
    "taskId": "{{taskId}}",
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

参数来源

- `planTaskVersion / contextHash` 最新 get-technical-plan 返回 data.taskVersion / data.contextHash，且来源读取前后指纹一致；version 是原生整数，不用示例 0。
- `bodyMd` 该任务已生成的完整非空 Markdown 方案，不是摘要或文件路径；保留实际换行。

## 调用前

version 取方案查询的 taskVersion；contextHash 必须来自读取来源前后均一致的当前值，示例零串不得提交。当前负责人且任务非终态；每任务一份 bodyMd≤100 KiB、非空，无内部附件引用。用户已授权执行任务时必要的方案保存不增加审批；已有 ready 方案经代码核对仍适用时不调用本接口，避免无变化地递增版本/修订。

## 请求字段

- `version` 必填 integer，最小 0
- `contextHash` 必填 string，正则 `^[a-f0-9]{64}$`
- `bodyMd` 必填 string
- `projectId` 必填 string (uuid)
- `taskId` 必填 string (uuid)
- `idempotencyKey` 必填 string，正则 `^[\x21-\x7e]{1,64}$`

## 成功数据与后续操作

`data` 字段

- `status` string
- `revision` integer
- `updatedAt` string / null
- `updatedBy` string / null
- `taskId` string (uuid)
- `taskVersion` integer
- `contextHash` string
- `bodyMd` string / null

关联需求已取消时拒绝新保存，已成功请求仍按原键原参恢复。保存递增任务版本及方案修订；回读 get-technical-plan 确认 ready/实际正文，再 get-task 读取最新版本开始。来源冲突保留草稿并重新设计，不只刷新指纹或版本覆盖；未知结果用原键/原参恢复，不能用新版本重发原未知请求。

## 失败与恢复

按[写入恢复](../protocol.md#写入记录与恢复)处理。成功核对当前对象，冲突保留草稿并重读。
