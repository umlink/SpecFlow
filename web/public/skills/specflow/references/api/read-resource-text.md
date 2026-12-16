# 读取指定资料静态文本

只读，组织由会话确定。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/resources/text",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "requirementId": "{{requirementId}}",
    "resourceId": "{{resourceId}}",
    "contentRevision": "{{contentRevision}}",
    "category": "{{category}}",
    "entryPath": "{{entryPath}}",
    "snapshotId": "{{snapshotId}}"
  }
}
```

## 来源、结果与边界

resourceId/contentRevision/category 取同一已选文件节点或来源清单，category 为 prd/prototype，修订为正整数；历史读取带对应 snapshotId，当前读取省略。entryPath 只用于压缩包，取已读目录的真实 HTML 路径；未提供时使用服务端返回的 `defaultEntry`，无默认入口须询问，不能猜路径。本轮[需求上下文](get-requirement.md)已含同修订的 PRD 正文或[需求缓存](../cache.md)已核验命中时直接复用。

成功 data 含 resourceId、contentRevision、sha256、format、text。prd 的 format=markdown；prototype 的 format=static_semantics，压缩包仅提取所选入口 HTML，必要脚本通过原包下载后按需读取；静态语义仅表示提取的静态结构，不等于完整 HTML、脚本执行或浏览器验收。sha256 对应原文件字节。JSON 最多 1 MiB。已选 PRD 正文返回 413 时按 [同修订原稿下载](download-resource.md) 读取完整文本。

当前修订变化返回 409；历史不匹配、缺失或旧格式停止并说明范围，不切换到最新正文冒充历史。无权/撤权停止，不能当作文件缺失忽略。
