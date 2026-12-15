# 读取任务独立技术方案

只读。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/tasks/technical-plan/query",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "taskId": "{{taskId}}"
  }
}
```

参数来源

- `projectId / taskId` 本次已选本人任务；核对来源前后的查询使用相同对象，仅查询状态不要求额外查询一次。

## 调用前

读取任务后或读取业务资料前记录本次 contextHash，用于判定设计期间业务来源是否改变。

## 请求字段

- `projectId` 必填 string (uuid)
- `taskId` 必填 string (uuid)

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

返回 taskId/taskVersion/contextHash/bodyMd、status=missing/stale/ready、revision/updatedAt/updatedBy。ready 只证明业务指纹匹配，不证明仓库代码没变；核对当前代码及来源读取前后同一指纹、当前方案仍 ready 后，仍适用则直接复用，不保存或递增版本。仅 missing/stale 或确需修订时生成方案，设计后核对同一来源指纹才保存；来源核对不是无变化的保存/回读。

## 失败与恢复

只读重试见[错误决策](../protocol.md#错误决策)。
