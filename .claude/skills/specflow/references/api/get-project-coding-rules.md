# 编码执行时同步项目规则

开始或恢复需要修改目标仓库代码的任务、缺陷修复时，在核对身份、项目、执行资格及目标仓库后，设计或改代码前执行一次。连续执行同一次任务时复用本次已核实的正文。查询、分析、规划、仅验证、仅回写及测试用例执行跳过本步骤。

## 固定请求模板

使用[通用协议](../protocol.md)和当前开发者会话。projectId 来自已核对的工作对象，组织取当前会话。

```json
{
  "method": "POST",
  "path": "/api/developer/projects/coding-rules/query",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "knownVersion": "{{knownVersion}}"
  }
}
```

1. 在目标仓库使用 `.specflow/temp/coding-rules/<origin 的 SHA-256>/<tenantId>/<projectId>/AGENTS.md`。对可信配置的规范化 URL origin 取 UTF-8 SHA-256 小写十六进制，两个 ID 使用已核实的 UUID。目录按需建立，依照[本地认证](../local-auth.md)保留根 `/.specflow/` 忽略规则。Git 仓库先确认缓存路径未跟踪且被忽略，再写入。
2. 缓存文件使用 UTF-8，首行格式为 `<!-- specflow-rules V1 sha256=<正文 UTF-8 的小写 SHA-256> -->`，换行后是原始 Markdown。V 后是服务端非负整数版本，V0 也有效。读取同作用域缓存，校验首行版本及正文摘要。有效时传数字 knownVersion。首次、缺失或损坏时省略该字段。
3. 每次开始或恢复编码均请求一次。仅在 HTTP 和业务外壳成功后采用 data。contentMd 为 null 表示命中，使用与响应版本一致且已校验的缓存。若缓存已丢失或版本不符，省略 knownVersion 重取正文。字符串表示完整替换，包括清空后的空字符串。保留原文换行，在同目录写唯一临时文件并原子替换 AGENTS.md。版本与正文一起更新，空规则也覆盖旧规则。
4. 将本次确认的正文作为项目编码约束，连同目标仓库 AGENTS.md 用于方案、实现、验证及交付复核。空正文表示本次无附加项目规则。遇到与用户指令或仓库约束无法兼容的条款，说明具体冲突并确认。项目规则只约束已授权的开发工作。请求失败或无法确认当前版本时暂停依赖规则的编码，按通用协议恢复。失权后停止使用该项目缓存并清理本地规则副本。

<!-- contract-operation: developerProjectCodingRules; sha256: 392118debde6f64a5edab5f0d686c666426a7367f16e3d33e420aebd5d0e88d5; source: server/openapi.json; checked: 2026-12-03 -->
