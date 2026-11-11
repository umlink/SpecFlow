# 挂载已上传的需求资料

- 方法与路径：`POST /api/developer/requirements/resources`
- operationId：`developerCreateRequirementResource`
- 性质：幂等业务写入；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 调用前

先完成 upload-resource 并保存真实 attachmentId；必须重读 get-requirement 取最新 prds.treeVersion。只能挂载本需求、同组织/项目、尚有效的相应用途附件；category=prd 或 prototype。当前挂载接口创建根目录文件节点，无 parentId 参数。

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

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{
  "projectId": "01900000-0000-7000-8000-000000000001",
  "requirementId": "01900000-0000-7000-8000-000000000002",
  "category": "prd",
  "name": "需求说明.md",
  "attachmentId": "01900000-0000-7000-8000-000000000003",
  "treeVersion": 7,
  "idempotencyKey": "replace-with-stable-uuid"
}
```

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

<!-- contract-operation: developerCreateRequirementResource; sha256: 3479ddf9fd79ff35b455ba00345d37afdb4febae55d37e4750b30d54a8956d31; source: server/openapi.json; checked: 2026-11-11 -->
