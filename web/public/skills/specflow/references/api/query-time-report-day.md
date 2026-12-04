# 查询本人当天工时

POST `/api/developer/timesheets/day/query`，只读，使用开发者 accessToken。请求、分页和错误按[通用协议](../protocol.md)。

```json
{
  "method": "POST",
  "path": "/api/developer/timesheets/day/query",
  "auth": "developer",
  "format": "json",
  "body": { "cursor": "{{cursor}}", "limit": 50, "references": "{{references}}" }
}
```

references 为已识别的编号数组，缺省删除或传空数组，最多48项，每项 `{projectId,code}`，projectId 取当前确认项目，code 为完整任务T或缺陷D编号。返回 resolvedSources 中的 projectId/type/id/code/title，用其真实UUID填 source。查询按项目成员资格，覆盖同项目其他成员任务和缺陷；无权项目或编号未命中返回404，格式或对象类型错误返回400。后续分页保持同一 references，不以本人任务列表替代精确解析。

cursor 只取上一页 nextCursor，首页删除字段；limit 为1～100整数，默认50。组织与本人由身份确定，不传 userId、tenantId 或日期。

成功 data 包含 today、timezone、stepHours、dailyMaxHours、editWindowDays、totalHours、dayVersion、hasRestrictedEntries、calendarDay、resolvedSources、items、nextCursor。totalHours 是同组织本人当天全部工时。明细仅包含当前有项目成员访问权的记录，受限部分不返回标题/备注/来源。hasRestrictedEntries 为 true 时说明部分明细不可展开，仍计入总量。

calendarDay 包含 date（与 today 相同）、festivals（id/name 数组）、lunarDateText（如“正月十五”）、festivalStatus、isWorkday 和 scheduleSource。festivalStatus 为 calculated 时采用计算结果；unavailable 时 festivals 为空、农历为空，表示信息无法计算。scheduleSource 固定为 tenant_workdays，工作日只按组织工作周判断；节日本日及传统节日不代表连续假期或官方调休安排。

每项含 id、projectId、projectName、taskId、taskCode、taskTitle、hours、note、reportSourceKey、version。任务以 taskId 判定，非任务以 reportSourceKey 和内容判定，来源为空的历史记录保留原字段。工时字符串精确到两位。

游标绑定身份、日期和日版本；nextCursor 为空才读完。版本或日期变化返回409，从首页重新查询，不拼接旧页。完整读取后保留 today 和 dayVersion 供提交，不能把可见明细之和当作全局总量。

<!-- contract-operation: developerTimeReportDay; sha256: 6e3fa9f20a6d2907beaa8b3cbaf5f965cc6b888fe3571b4295d7ca0e114101ac; source: server/openapi.json; checked: 2026-12-04 -->
