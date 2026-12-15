# 独立新建本人任务

幂等业务写入。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/tasks",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "data": {
      "title": "{{title}}",
      "descriptionMd": "{{descriptionMd}}",
      "priority": "{{priority}}",
      "requirementId": "{{requirementId}}",
      "estimateHours": "{{estimateHours}}",
      "dueDate": "{{dueDate}}",
      "iterationId": "{{iterationId}}",
      "parentTaskId": "{{parentTaskId}}",
      "attachments": "{{attachments}}",
      "documents": "{{documents}}",
      "confirmCompletedRequirement": "{{confirmCompletedRequirement}}"
    },
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

## 来源、约束与结果

展示具体任务并确认后保存；按需求拆解的多项任务优先用requirements/tasks批量入口，保留其来源和已有集合校验。本接口用于用户明确独立新建，不替代规划导入的保护。data复用taskCreate但不接受assigneeId，服务端固定本人负责，状态todo。title必填1～200；可选descriptionMd(null或最多100KiB)、priority(P0～P3)、requirementId/iterationId(null或真实UUID)、estimateHours(null或>0的十进制字符串，整数最多4位/小数最多2位)、dueDate(null或YYYY-MM-DD)、parentTaskId、attachments、documents、confirmCompletedRequirement；只发本次明确涉及的字段。富文本/附件须按现有受保护上传和引用规则，不自行构造资源ID。

关联对象必须同项目有效，需求任务迭代继承/已完成需求确认、子任务及状态约束沿现有业务服务。不得自动添加confirmCompletedRequirement绕过409。成功data为任务详情，记录ID并回读；不自动开始执行或完成任务。

## 恢复

按[写入恢复](../protocol.md#写入记录与恢复)处理。成功核对当前对象，409 保留草稿并重读。
