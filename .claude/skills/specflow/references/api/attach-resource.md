# 挂载已上传的需求资料

- 方法与路径：`POST /api/developer/requirements/resources`
- operationId：`developerCreateRequirementResource`
- 性质：幂等业务写入；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按 [填值与发送规则](../request-building.md) 替换整个占位值，保留原生类型；未提供的可选字段删除，业务条件必需字段不能省略。以下元数据不进入业务 JSON。

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/resources",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "requirementId": "{{requirementId}}",
    "category": "{{category}}",
    "name": "{{name}}",
    "attachmentId": "{{attachmentId}}",
    "treeVersion": "{{treeVersion}}",
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

projectId、对象 ID、稳定键、分页和用户过滤的公共来源见 [固定来源](../request-building.md#常用值的固定来源)；本接口分支如下：

| 变量            | 固定取值来源与缺失处理                                                   |
| --------------- | ------------------------------------------------------------------------ |
| category / name | 当前已确认 PRD 或 HTML 阶段及其挂载显示名称；category 仅 prd/prototype。 |
| attachmentId    | 本次已验证上传响应 data.id；未知上传结果不能编造 ID。                    |
| treeVersion     | 挂载前 get-requirement 返回的 data.prds.treeVersion（原生整数）。        |

## 调用前

先完成 upload-resource 并保存真实 attachmentId；必须重读 get-requirement 取最新 prds.treeVersion。只能挂载本需求、同组织/项目、尚有效的相应用途附件；category=prd 或 prototype。当前挂载接口创建根目录文件节点，无 parentId 参数。

本接口用于新增节点；用户要更新已有 PRD/HTML 时使用 [原节点替换](replace-resource.md)，不重复挂载同名文件代替更新。

## 请求字段

| 字段           | 必填 | 类型          | 限制/默认                  |
| -------------- | ---- | ------------- | -------------------------- |
| projectId      | 是   | string (uuid) | 见业务规则                 |
| requirementId  | 是   | string (uuid) | 见业务规则                 |
| category       | 是   | string        | 枚举 "prd", "prototype"    |
| name           | 是   | string        | 最少字符 1；最多字符 200   |
| attachmentId   | 是   | string (uuid) | 见业务规则                 |
| treeVersion    | 是   | integer       | 最小 0；最大 4294967295    |
| idempotencyKey | 是   | string        | 正则 `^[\x21-\x7e]{1,64}$` |

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段     | 结构                                                                                                                                                           |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node`        | object；字段：id, category, nodeType, parentId, name, sortOrder, attachmentId, contentRevision, version, createdBy, uploaderId, updatedAt, mimeType, sizeBytes |
| `treeVersion` | integer                                                                                                                                                        |
| `prdVersion`  | integer                                                                                                                                                        |

返回 node/treeVersion/prdVersion；记录节点与附件 ID，回读资料树核对。树版本冲突重读后重新核对授权与请求，不用新键绕过未知结果；上传过期时停止自动挂载，说明需重新上传。每份资料分别用稳定键。

## 失败与恢复

写入前保存完整原参数、键、身份和授权内容。有效七天窗口内仅按通用协议最多一次同身份/同参/同键恢复；版本或来源冲突保留草稿并重读，修改参数需形成明确的新操作。结果未知时不能换键或仅更新版本重发；返回原快照后再回读当前对象。

<!-- contract-operation: developerCreateRequirementResource; sha256: e2c04326d27c66dc30af4deebacb5fc4dc1622f80dca3fcab9270332239e233b; source: server/openapi.json; checked: 2026-11-11 -->
