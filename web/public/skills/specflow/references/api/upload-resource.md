# 上传需求 PRD 或 交互稿

- 方法与路径：`POST /api/developer/requirements/resource-uploads`
- operationId：`developerUploadRequirementResource`
- 性质：非幂等文件上传；Content-Type：`multipart/form-data`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按[模板规则](../request-building.md#模板填值规则)填入原生值，只发送业务参数。

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/resource-uploads",
  "auth": "developer",
  "format": "multipart",
  "query": {
    "projectId": "{{projectId}}",
    "requirementId": "{{requirementId}}",
    "category": "{{category}}"
  },
  "file": {
    "field": "file",
    "path": "{{filePath}}",
    "mimeType": "{{fileMime}}"
  }
}
```

通用变量见[固定来源](../request-building.md#常用值的固定来源)。本接口另需：

| 变量                                 | 固定取值来源与缺失处理                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- |
| projectId / requirementId / category | 已经成功创建的需求及当前已确认的 prd/prototype 阶段；category 显式传入 query。                 |
| filePath / fileMime                  | 用户已确认实际文件的绝对路径与匹配的 MIME（见下文）；检查实际文件字节，不能读 Token 文件充数。 |

## 调用前

查询参数为 projectId、requirementId、category；body 为 multipart/form-data，恰好一个 file。prd 使用 UTF-8 .md（text/markdown）≤1 MiB。prototype 单份 ≤5 MiB，支持自包含 .html（text/html）、.zip（application/zip）、.7z（application/x-7z-compressed）、.rar（application/vnd.rar）、.tar.gz 或 .tgz（application/gzip）。压缩包最多 128 文件、展开合计 20 MiB、单文件 5 MiB，保留安全相对路径并至少含一个 HTML，优先使用根目录 index.html，否则自动打开唯一 HTML，多页时选择入口。不支持加密、链接或特殊文件。这是`specflow-prd` 的文件范围约束，服务器仍独立验证实际文件。文件内容/大小必须与用户确认一致。

## 请求字段

查询参数：

| 字段          | 必填 | 类型          | 限制                    |
| ------------- | ---- | ------------- | ----------------------- |
| projectId     | 是   | string (uuid) | 见业务规则              |
| requirementId | 是   | string (uuid) | 见业务规则              |
| category      | 是   | string        | 枚举 "prd", "prototype" |

multipart body：

| 字段 | 必填 | 类型            | 限制/默认  |
| ---- | ---- | --------------- | ---------- |
| file | 是   | string (binary) | 见业务规则 |

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段         | 结构                                                                     |
| ----------------- | ------------------------------------------------------------------------ |
| `prototypeBundle` | 可选/null；压缩包含 entries（HTML 路径）和 defaultEntry（默认路径/null） |
| `id`              | string (uuid)                                                            |
| `originalName`    | string                                                                   |
| `mimeType`        | string                                                                   |
| `sizeBytes`       | integer                                                                  |
| `uploaderId`      | string (uuid)                                                            |
| `status`          | string                                                                   |
| `expiresAt`       | string / null (date-time)                                                |
| `createdAt`       | string (date-time)                                                       |
| `contentPath`     | string                                                                   |
| `stableReference` | string                                                                   |

返回临时附件 id、sizeBytes、expiresAt 等元信息（本地文件摘要另行记录，不假设响应包含 sha256），立即私有记录，再 attach-resource 显式挂载并回读。该接口无业务 idempotencyKey，普通请求日志或文件摘要不构成服务端防重。超时/断流/5xx 后不自动重传；已知附件 ID 时可尝试合法挂载与资料树核对，无 ID 且无法判定时停在结果未知并交由用户核对。不要调用未开放的上传查询接口。

## 失败与恢复

**不支持业务幂等，不自动重传。** 输入、身份或文件错误先修正；网络/超时/5xx 可能在上传成功后发生，记录结果未知；详情查不到不能证明未上传。已确认成功则保存附件 ID，挂载失败复用仍有效附件。

<!-- contract-operation: developerUploadRequirementResource; sha256: a894adeaddaad575b4612082fbadb87644730a0f6433f657e76a343d8b3529c6; source: server/openapi.json; checked: 2026-11-11 -->
