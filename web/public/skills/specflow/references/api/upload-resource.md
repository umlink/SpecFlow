# 上传需求 PRD 或 HTML 资料

- 方法与路径：`POST /api/developer/requirements/resource-uploads`
- operationId：`developerUploadRequirementResource`
- 性质：非幂等文件上传；Content-Type：`multipart/form-data`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 调用前

查询参数为 projectId、requirementId、category；body 为 multipart/form-data，恰好一个 file。prd 使用 UTF-8 .md ≤1 MiB，prototype 使用自包含 .html ≤5 MiB；这是`specflow-prd` 的文件范围约束，服务器仍独立验证实际文件。文件内容/大小必须与用户确认一致。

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

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

查询参数：`projectId=<真实项目ID>&requirementId=<真实需求ID>&category=prd`。
文件字段：`file`，实际二进制文件；不要把本地路径字符串当作文件内容。

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段         | 结构                      |
| ----------------- | ------------------------- |
| `id`              | string (uuid)             |
| `originalName`    | string                    |
| `mimeType`        | string                    |
| `sizeBytes`       | integer                   |
| `uploaderId`      | string (uuid)             |
| `status`          | string                    |
| `expiresAt`       | string / null (date-time) |
| `createdAt`       | string (date-time)        |
| `contentPath`     | string                    |
| `stableReference` | string                    |

返回临时附件 id、sizeBytes、expiresAt 等元信息（本地文件摘要另行记录，不假设响应包含 sha256），立即私有记录，再 attach-resource 显式挂载并回读。该接口无业务 idempotencyKey，普通请求日志或文件摘要不构成服务端防重。超时/断流/5xx 后不自动重传；已知附件 ID 时可尝试合法挂载与资料树核对，无 ID 且无法判定时停在结果未知并交由用户核对。不要调用未开放的上传查询接口。

## 失败与恢复

**不支持业务幂等，不自动重传。** 输入、身份或文件错误先修正；网络/超时/5xx 可能在上传成功后发生，记录结果未知；详情查不到不能证明未上传。已确认成功则保存附件 ID，挂载失败复用仍有效附件。

<!-- contract-operation: developerUploadRequirementResource; sha256: 7962a6cb075cb7d14b475f9f2ef6c46216cdaeac8c76f4e3d64bcf5b12a8e13c; source: server/openapi.json; checked: 2026-11-11 -->
