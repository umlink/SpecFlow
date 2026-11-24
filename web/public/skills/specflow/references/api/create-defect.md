# 独立新建本人缺陷

- 方法与路径：`POST /api/developer/defects`
- operationId：`developerCreateDefect`
- 性质：幂等业务写入；使用开发者 accessToken，服务端实时复核访问与对象规则。

## 固定请求模板

按 [填值规则](../request-building.md) 替换原生值；projectId及对象ID均来自明确目标/实际读取，version是非负整数，稳定键为1～64个可见ASCII字符。删除未使用的可选字段；steps为原生数组，data/query/sources为原生对象，不把它们编码成字符串。不能直接发送占位符。

```json
{
  "method": "POST",
  "path": "/api/developer/defects",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "data": {
      "title": "{{title}}",
      "descriptionMd": "{{descriptionMd}}",
      "category": "{{category}}",
      "requirementId": "{{requirementId}}",
      "sourceTestCaseId": "{{sourceTestCaseId}}",
      "severity": "{{severity}}",
      "priority": "{{priority}}",
      "scene": "{{scene}}",
      "attachments": "{{attachments}}",
      "documents": "{{documents}}"
    },
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

## 来源、约束与结果

先展示实际缺陷内容并确认，不能因为用例失败就自动创建。data复用defectCreate但不接受assigneeId，服务端固定本人负责、本人报告，状态reported。title1～200；可选descriptionMd(null或最多100KiB)、severity(critical/high/medium/low)、scene(online/offline，省略时为 offline)、priority(P0～P3)、requirementId/sourceTestCaseId（真实 UUID；独立创建必须提供需求，来源用例可解析需求）、attachments、documents。只发已确认范围，来源用例及关联对象须同项目，来源需求必须一致；缺陷来源保存用例编码/标题快照。来源用例与永久删除共享锁，已删除源不能创建悬空关联。data为完整缺陷详情，记录真实ID并回读；不自动开始修复或关闭缺陷。

正文统一使用 [缺陷问题描述](../markdown.md#缺陷问题描述) 的四节格式。独立新建填写 requirementId；来源用例已确认时可仅填写 sourceTestCaseId，并由服务端解析需求。

## 缺陷类型

新版 SpecFlow 提单确认一个 `category`，按主要问题选择。

| 值                    | 类型       | 判断依据                                     |
| --------------------- | ---------- | -------------------------------------------- |
| `FUNCTIONAL`          | 功能异常   | 已明确的功能未按预期运行                     |
| `EXPERIENCE`          | 体验问题   | 界面或交互影响理解和操作                     |
| `PERFORMANCE`         | 性能不足   | 响应或处理速度未达预期                       |
| `SECURITY_COMPLIANCE` | 安全合规   | 涉及访问权限、数据保护或合规规则             |
| `UNCLEAR_REQUIREMENT` | 需求不明确 | 已有规则缺失、冲突或有歧义，无法判定正确表现 |

API 兼容旧请求省略该字段，成功响应此时返回 `category: null`。旧请求重试使用原始请求体及幂等键。

## 恢复

本操作支持稳定键；记录原身份、完整参数与键。未知结果按通用协议最多一次原请求恢复，不更换版本或键；成功后读取当前对象，原幂等快照不代表当前状态。 无权/归档停止，409保留草稿并核对实际来源，不自动扩权或改规则。详见 [通用协议](../protocol.md)。

<!-- contract-operation: developerCreateDefect; sha256: 47c8ac2bea8289ff7c8c7b9e692fa3d4223bf4f886178c0b51af13314ad8056a; hash-input: sorted operation JSON; source: server/openapi.json; checked: 2026-11-24 -->
