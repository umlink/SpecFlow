# 读取需求来源清单

只读，组织由会话确定。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/sources/query",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "requirementId": "{{requirementId}}",
    "snapshotId": "{{snapshotId}}"
  }
}
```

## 来源、结果与边界

projectId/requirementId 取明确目标；snapshotId 仅取该需求用例详情或已读清单的真实来源 ID，不提供则删除该字段、读取当前快照。无快照返回冲突，不生成 ID 或写入快照。

成功按 JSON 外壳取 data：snapshotId、contentHash、legacy、contentChangeRevision、requirement、sources。sources 含 resourceId、kind、name、attachmentId、contentRevision、sha256 及可选格式信息。清单不是正文；legacy=true 表示旧格式不能可靠解析，不以当前内容替代历史。按需使用 [静态文本](read-resource-text.md) 或 [原稿下载](download-resource.md)，历史读取带该 snapshotId；不预取所有文件。只读，不更新已读或测试基线。

`requirement.confirmedClarifications` 保存该快照已确认的问题、ID、说明。字段可省略，旧快照保留原内容。待明确项从[需求详情](get-requirement.md)读取，不作为可执行预期。
