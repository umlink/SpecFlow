# 查询需求业务模块

- 方法与路径：`POST /api/developer/requirements/business-modules/query`
- operationId：`developerRequirementBusinessModules`
- 只读；使用开发者 accessToken。协议、错误及恢复见 [通用协议](../protocol.md)。

## 固定请求模板

按 [固定来源与填值规则](../request-building.md) 填写真实项目和已经创建的需求 ID。

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/business-modules/query",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "requirementId": "{{requirementId}}"
  }
}
```

两字段均为必填 UUID；组织由当前会话确定。不能用其他需求的模块列表替代。

## 成功数据

HTTP 200 且外壳成功后读取 `data`：`items` 为完整模块列表（最多 100 项），每项含 `id`、`requirementId`、`name`、`version`；`version` 是集合版本，`sourceVersion` 是需求版本，`prdVersion` 是 PRD 资料版本。记录这三个顶层版本，供 [确认后批量保存](add-business-modules.md) 使用；模块自身版本不能替代集合版本。

无权、组织停用或对象不存在时停止，不据此判断模块不存在或换需求保存。

<!-- contract-operation: developerRequirementBusinessModules; sha256: 2f5780e1ae29d0efcd4d96668c77fb0c32acae1844e2f966910ff3cb83102ce1; source: server/openapi.json; checked: 2026-11-13 -->
