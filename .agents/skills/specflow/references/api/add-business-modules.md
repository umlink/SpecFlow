# 确认后批量保存需求业务模块

- 方法与路径：`POST /api/developer/requirements/business-modules`
- operationId：`developerAddRequirementBusinessModules`
- 幂等业务写入；使用开发者 accessToken。协议、确认、错误及恢复见 [通用协议](../protocol.md)。

## 固定请求模板

按 [固定来源与填值规则](../request-building.md) 填入已确认名称数组和 [模块查询](list-business-modules.md) 返回的顶层版本。

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/business-modules",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "requirementId": "{{requirementId}}",
    "version": "{{version}}",
    "sourceVersion": "{{sourceVersion}}",
    "prdVersion": "{{prdVersion}}",
    "names": "{{names}}",
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

`version/sourceVersion/prdVersion` 填原生非负整数，`names` 填原生字符串数组。projectId、requirementId 为真实 UUID；idempotencyKey 为 1～64 个 ASCII 可见字符，来源及恢复规则见共享协议。

## 保存规则

用户已经核对候选并确认具体选择，才发送所选 `names`，不能把初始默认全选当成用户确认。名称去除首尾空格后 1～100 字符，批次 1～100 项；空选择不发请求。批次内部和同一需求已有同名项自动去重，每需求最多 100 个模块。不修改其他需求、用例或需求状态。需求取消、项目归档及失权拒绝写入。

接口的 sourceVersion/prdVersion 为可选并受校验；本 Skill 已读取它们，必须原样提交，不能省略来绕过来源变化。

## 结果与恢复

HTTP 200 且业务外壳成功后，`data` 为 `{version, items}`，items 只包含本次新增模块，不含已存在模块或来源版本。完整列表及 sourceVersion/prdVersion 通过 [查询](list-business-modules.md) 获取。记录真实模块 ID 和名称并回读，核对所选名称均已关联；已存在项保留原 ID，不声称它们被重新创建。重复请求使用原身份、完整参数及原键。

409 时保留清单，说明需求/PRD/模块集合已变化并重新读取；修改选择或来源后需要确认新的具体内容，不能只更新版本换键强推。结果未知按共享协议最多一次原请求恢复，不直接进入后续阶段。没有完成保存时明确报告该阶段尚未完成。

<!-- contract-operation: developerAddRequirementBusinessModules; sha256: 6a935b91d1338d02d6e3d5eee995d53b4bc3b5b2e3aab11c3ea29c3f46446a1f; hash-input: sorted operation JSON; source: server/openapi.json; checked: 2026-11-24 -->
