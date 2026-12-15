# 下载指定 PRD 或交互稿原文件

方法：POST；鉴权：工具内部注入开发者 accessToken；JSON 请求，组织由会话确定。按 [协议](../protocol.md) 和 [填值规则](../request-building.md) 复用传输。以下 method/path/auth/format 为元数据，仅发送 body。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/resources/download",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "requirementId": "{{requirementId}}",
    "resourceId": "{{resourceId}}",
    "contentRevision": "{{contentRevision}}",
    "category": "{{category}}",
    "snapshotId": "{{snapshotId}}"
  }
}
```

## 来源、结果与边界

字段来源同 [静态文本读取](read-resource-text.md)，下载不需要 entryPath；snapshotId 仅历史读取时提供。只下载明确选定修订，不读其他附件。

成功须 HTTP 200、Content-Type=application/octet-stream；X-Content-Revision 必须等于请求修订，X-Content-SHA256 必须等于实际完整文件 SHA256。保留原始字节和 BOM：HTML 或静态压缩包 最多 5 MiB、PRD 最多 1 MiB，保存至本次 `.specflow/drafts/` 并记录资源/修订/hash。不能解析 JSON 外壳、把静态语义写成原 HTML，或将错误页/截断响应当原稿。按 Content-Disposition 保存真实 .html/.zip/.7z/.rar/.tar.gz/.md 格式；压缩包保留完整原包，不将压缩包字节作为文本解码。仅下载不授权执行脚本；修改/预览按 prd 入口及用户范围执行。

已选 PRD 的上下文或文本读取明确返回 HTTP 413 时，可通过本接口读取同一份原稿。使用相同项目、需求、节点和 contentRevision，历史读取沿用同一 snapshotId。核对完整字节与约定的修订、摘要后以 UTF-8 严格解码。若缺当前节点信息，只读取不带 resourceId/contentRevision 且 includeRelatedTasks=false 的需求目录以核对已选节点；目录也失败就报告具体缺口。上传或挂载、替换已成功时保留该结果，只补正文回读。

错误保留真实 HTTP 状态与 JSON 错误外壳；403/404 停止，409 核对来源，不改 revision 强行继续。当前来源在读取期间变化会拒绝；历史资料缺失不退回当前内容。成功只读，无业务幂等键或写入恢复记录。

<!-- contract-operation: developerDownloadRequirementResource; sha256: 1cd6be66ec96f3f71af5c5945709d54840e0b4a587091a41b46c170403b55276; source: server/openapi.json -->
