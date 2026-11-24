# 读取测试用例

- 方法与路径：`POST /api/developer/test-cases/context`
- operationId：`developerTestCase`
- 性质：只读；使用开发者 accessToken，服务端实时复核访问与对象规则。

## 固定请求模板

按 [填值规则](../request-building.md) 替换原生值；projectId及对象ID均来自明确目标/实际读取，version是非负整数，稳定键为1～64个可见ASCII字符。删除未使用的可选字段；steps为原生数组，data/query/sources为原生对象，不把它们编码成字符串。不能直接发送占位符。

```json
{
  "method": "POST",
  "path": "/api/developer/test-cases/context",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "caseId": "{{caseId}}"
  }
}
```

## 来源、约束与结果

data 为用例详情：id/code/projectId/requirementId/title、businessModule{id,name}、assignee{id,displayName}、priority、method、state、executionStatus、smokeStatus、smokeNote、version、preconditionMd、steps[{stepId,action,expected}]、sourceRefs、createdBy/updatedBy 及时间。对象必须属于当前组织与项目；404 不证明某次未知删除已成功。

详情同时返回 `smokeStatus`（冒烟状态）及 `smokeNote`（当前说明或 null）。

`basisText` 是当前依据，未填写时为 `null`。`sourceSnapshotId` 对应原始生成来源，人工修改依据不会移动该历史基线。

## 恢复

仅查询允许按通用协议有界重试。 无权/归档停止，409保留草稿并核对实际来源，不自动扩权或改规则。详见 [通用协议](../protocol.md)。

<!-- contract-operation: developerTestCase; sha256: 2960acc52b6a96b33f67d4f8854bec898f4180983b7bc7743abc9012f4cb83c9; source: server/openapi.json; checked: 2026-11-24 -->

详情新增可选 sourceSnapshotId（UUID/null），用于读取保留的用例来源；旧回执可能未包含，不能据此编造基线。详情实时回读取得当前字段。
