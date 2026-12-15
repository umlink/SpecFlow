# 挂载已上传的需求资料

幂等业务写入。

## 固定请求模板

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

参数来源

- `category / name` 当前已确认 PRD 或 HTML 阶段及其挂载显示名称；category 仅 prd/prototype。
- `attachmentId` 本次已验证上传响应 data.id；未知上传结果不能编造 ID。
- `treeVersion` 挂载前 get-requirement 返回的 data.prds.treeVersion（原生整数）。

## 调用前

先完成 upload-resource 并保存真实 attachmentId；必须重读 get-requirement 取最新 prds.treeVersion。只能挂载本需求、同组织/项目、尚有效的相应用途附件；category=prd 或 prototype。当前挂载接口创建根目录文件节点，无 parentId 参数。

本接口用于新增节点；用户要更新已有 PRD/HTML 时使用 [原节点替换](replace-resource.md)，不重复挂载同名文件代替更新。

## 请求字段

- `projectId` 必填 string (uuid)
- `requirementId` 必填 string (uuid)
- `category` 必填 string，枚举 "prd", "prototype"
- `name` 必填 string，最少字符 1；最多字符 200
- `attachmentId` 必填 string (uuid)
- `treeVersion` 必填 integer，最小 0；最大 4294967295
- `idempotencyKey` 必填 string，正则 `^[\x21-\x7e]{1,64}$`

## 成功数据与后续操作

`data` 字段

- `node` object；字段：id, contentRevision, version
- `treeVersion` integer
- `prdVersion` integer

返回 node/treeVersion/prdVersion；记录节点与附件 ID，回读资料树核对。树版本冲突重读后重新核对授权与请求，不用新键绕过未知结果；上传过期时停止自动挂载，说明需重新上传。每份资料分别用稳定键。

## 失败与恢复

按[写入恢复](../protocol.md#写入记录与恢复)处理。成功核对当前对象，冲突保留草稿并重读。
