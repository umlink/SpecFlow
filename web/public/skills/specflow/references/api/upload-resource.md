# 上传需求 PRD 或 交互稿

非幂等文件上传。

## 固定请求模板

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

参数来源

- `projectId / requirementId / category` 已经成功创建的需求及当前已确认的 prd/prototype 阶段；category 显式传入 query。
- `filePath / fileMime` 用户已确认实际文件的绝对路径与匹配的 MIME（见下文）；检查实际文件字节，不能读 Token 文件充数。

## 调用前

查询参数为 projectId、requirementId、category；body 为 multipart/form-data，恰好一个 file。prd 使用 UTF-8 .md（text/markdown）≤1 MiB。prototype 单份 ≤20 MiB，支持自包含 .html（text/html）、.zip（application/zip）、.7z（application/x-7z-compressed）、.rar（application/vnd.rar）、.tar.gz 或 .tgz（application/gzip）。上传和替换都保留实际扩展名和文件字节。压缩包最多 128 个文件，解压后合计不超过 20 MiB，保留安全相对路径并至少含一个 HTML。优先打开根目录 `index.html`，其次打开根目录唯一的 HTML。根目录没有 HTML 时，打开最浅层唯一的 `index.html`。全包仅有一个 HTML 时直接打开，仍有歧义时手动选择。不支持加密、链接或特殊文件。文件内容/大小必须与用户确认一致。

## 请求字段

查询参数：

- `projectId` 必填 string (uuid)
- `requirementId` 必填 string (uuid)
- `category` 必填 string，枚举 "prd", "prototype"

multipart body：

- `file` 必填 string (binary)

## 成功数据与后续操作

`data` 字段

- `prototypeBundle` 可选/null；压缩包含 entries（HTML 路径）和 defaultEntry（默认路径/null）
- `id` string (uuid)
- `originalName` string
- `mimeType` string
- `sizeBytes` integer
- `uploaderId` string (uuid)
- `status` string
- `expiresAt` string / null (date-time)
- `createdAt` string (date-time)
- `contentPath` string
- `stableReference` string

返回临时附件 id、sizeBytes、expiresAt 等元信息（本地文件摘要另行记录，不假设响应包含 sha256），立即私有记录，再 attach-resource 显式挂载并回读。该接口无业务 idempotencyKey，普通请求日志或文件摘要不构成服务端防重。超时/断流/5xx 后不自动重传；已知附件 ID 时可尝试合法挂载与资料树核对，无 ID 且无法判定时停在结果未知并交由用户核对。不要调用未开放的上传查询接口。

## 失败与恢复

**不支持业务幂等，不自动重传。** 输入、身份或文件错误先修正；网络/超时/5xx 可能在上传成功后发生，记录结果未知；详情查不到不能证明未上传。已确认成功则保存附件 ID，挂载失败复用仍有效附件。
