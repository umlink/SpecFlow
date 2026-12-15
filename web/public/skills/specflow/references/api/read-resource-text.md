# 读取指定资料静态文本

方法：POST；鉴权：工具内部注入开发者 accessToken；JSON 请求，组织由会话确定。按 [协议](../protocol.md) 和 [填值规则](../request-building.md) 复用传输。以下 method/path/auth/format 为元数据，仅发送 body。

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

resourceId/contentRevision/category 取同一已选文件节点或来源清单，category 为 prd/prototype，修订为正整数；历史读取带对应 snapshotId，当前读取省略。entryPath 只用于压缩包，取已读目录的真实 HTML 路径；未提供时使用 defaultEntry（根目录 index.html 或唯一 HTML），无默认入口须询问，不能猜路径。PRD 当前正文已有 [需求上下文](get-requirement.md) 可读，不重复请求同份正文。

成功 data 含 resourceId、contentRevision、sha256、format、text。prd 的 format=markdown；prototype 的 format=static_semantics，压缩包仅提取所选入口 HTML，必要脚本通过原包下载后按需读取；静态语义仅表示提取的静态结构，不等于完整 HTML、脚本执行或浏览器验收。sha256 对应原文件字节。JSON 最多 1 MiB。已选 PRD 正文返回 413 时按 [同修订原稿下载](download-resource.md) 读取完整文本。

当前修订变化返回 409；历史不匹配、缺失或旧格式停止并说明范围，不切换到最新正文冒充历史。无权/撤权停止，不能当作文件缺失忽略。

<!-- contract-operation: developerRequirementResourceText; sha256: 43a2661d246dc2291d4cc73c066b96424d17deda83abd8ae24a9c26519de1de9; source: server/openapi.json -->
