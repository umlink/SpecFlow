# 独立新建本人任务

- 方法与路径：`POST /api/developer/tasks`
- operationId：`developerCreateTask`
- 性质：幂等业务写入；使用开发者 accessToken，服务端实时复核访问与对象规则。

## 固定请求模板

按 [填值规则](../request-building.md) 替换原生值；projectId及对象ID均来自明确目标/实际读取，version是非负整数，稳定键为1～64个可见ASCII字符。删除未使用的可选字段；steps为原生数组，data/query/sources为原生对象，不把它们编码成字符串。不能直接发送占位符。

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
      "labelIds": "{{labelIds}}",
      "attachments": "{{attachments}}",
      "documents": "{{documents}}",
      "confirmCompletedRequirement": "{{confirmCompletedRequirement}}"
    },
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

## 来源、约束与结果

展示具体任务并确认后保存；按需求拆解的多项任务优先用requirements/tasks批量入口，保留其来源和已有集合校验。本接口用于用户明确独立新建，不替代规划导入的保护。data复用taskCreate但不接受assigneeId，服务端固定本人负责，状态todo。title必填1～200；可选descriptionMd(null或最多100KiB)、priority(P0～P3)、requirementId/iterationId(null或真实UUID)、estimateHours(null或>0的十进制字符串，整数最多4位/小数最多2位)、dueDate(null或YYYY-MM-DD)、parentTaskId、labelIds、attachments、documents、confirmCompletedRequirement；只发本次明确涉及的字段。富文本/附件须按现有受保护上传和引用规则，不自行构造资源ID。

关联对象必须同项目有效，需求任务迭代继承/已完成需求确认、子任务及状态约束沿现有业务服务。不得自动添加confirmCompletedRequirement绕过409。成功data为任务详情，记录ID并回读；不自动开始执行或完成任务。

## 恢复

本操作支持稳定键；记录原身份、完整参数与键。未知结果按通用协议最多一次原请求恢复，不更换版本或键；成功后读取当前对象，原幂等快照不代表当前状态。 无权/归档停止，409保留草稿并核对实际来源，不自动扩权或改规则。详见 [通用协议](../protocol.md)。

<!-- contract-operation: developerCreateTask; sha256: df56af12280d60f0293f2f3a38fe08dd830e417e1189a76dd18083a8b3f35361; hash-input: sorted operation JSON; source: server/openapi.json; checked: 2026-11-24 -->
