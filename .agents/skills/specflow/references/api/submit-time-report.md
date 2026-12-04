# 提交本人当天工时

POST `/api/developer/timesheets/day/submit`，幂等业务写入。认证、成功外壳、原请求保存与恢复按[通用协议](../protocol.md)。仅已授权填报使用，预览和分析不提交。

```json
{
  "method": "POST",
  "path": "/api/developer/timesheets/day/submit",
  "auth": "developer",
  "format": "json",
  "body": {
    "mode": "{{mode}}",
    "workDate": "{{workDate}}",
    "expectedDayVersion": "{{expectedDayVersion}}",
    "idempotencyKey": "{{idempotencyKey}}",
    "targetHours": "{{targetHours}}",
    "entries": "{{entries}}"
  }
}
```

| 字段               | 固定来源与规则                                               |
| ------------------ | ------------------------------------------------------------ |
| mode               | 自动为 daily_target，手动为 manual_entry                     |
| workDate           | 完整当天查询的 today，不使用宿主日期                         |
| expectedDayVersion | 同一次完整查询的 dayVersion，保持整数                        |
| idempotencyKey     | 冻结草稿后生成并保存的1～64位可见ASCII稳定键                 |
| targetHours        | 自动全天目标的十进制字符串，0.5～24且0.5倍数；手动删除本字段 |
| entries            | 实际新增明细数组，自动1～48项，手动恰好1项                   |

每项严格为 `{projectId,source,hours,note}`。projectId 取已确认的有权当前项目；hours 为十进制字符串，0.5～24且0.5倍数，同时满足组织步长；note 为1～500字符的实际工作内容。

source 按类型只采用一种固定结构，UUID均来自平台真实查询。

- task 为 `{type:"task",taskId}`。
- defect 为 `{type:"defect",defectId}`，同项目真实缺陷，工时分类仍为非任务。
- activity 为 `{type:"activity",repositoryKey,activityId}`。repositoryKey 是规范化仓库身份的64位小写SHA-256，activityId 是已冻结或复用的事项UUID。

提交前完整查询当天记录，列出已填内容，按 dailyrpt 入口完成用户选择并排除当天相同来源。自动必须“当前已填＋本批新增＝targetHours”，手动只校验本笔与每日上限。本批新增合计不超过24h；同批重复来源、已填任务/来源、旧日版本、跨项目对象、无权及归档均拒绝。所有明细、日汇总、审计与幂等回执一起提交或回滚。

成功 data 为 mode、workDate、submittedHours、totalHours、dayVersion 和 entryIds。totalHours 是该批次写入时的累计值，重复同键返回原回执；后续记录可能变化，仍按入口回读当天记录核对 IDs 和当前合计。

409 日版本变化时重查并让用户处理新差异，不能自动改写原请求；同键不同参数冲突不能生成新键绕过。未知结果保留原键恢复，幂等键有效期沿用协议的7天边界，过期不能自动重放。回放重验当前访问与原记录资格，失权或原记录已删除时停止恢复并说明未核实状态。

<!-- contract-operation: developerSubmitTimeReport; sha256: 3ebe02283d6e861ab29ebeb345405c886359bf6df2b03049869a947c1fb6d14f; source: server/openapi.json; checked: 2026-12-04 -->
