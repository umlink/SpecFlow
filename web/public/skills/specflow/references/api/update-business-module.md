# 确认后重命名业务模块

- 方法与路径：`POST /api/developer/requirements/business-modules/update`
- operationId：`developerUpdateBusinessModule`
- 性质：非幂等版本写入；使用开发者 accessToken，服务端实时复核访问与对象规则。

## 固定请求模板

按 [填值规则](../request-building.md) 替换原生值；projectId及对象ID均来自明确目标/实际读取，version是非负整数，稳定键为1～64个可见ASCII字符。删除未使用的可选字段；steps为原生数组，data/query/sources为原生对象，不把它们编码成字符串。不能直接发送占位符。

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/business-modules/update",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "requirementId": "{{requirementId}}",
    "moduleId": "{{moduleId}}",
    "data": {
      "version": "{{version}}",
      "name": "{{name}}"
    }
  }
}
```

## 来源、约束与结果

先读取同需求模块列表，明确原名/新名、模块ID及关联用例仍保持同一模块的影响，用户确认后提交。data.version取选定模块的version（不是列表version），name非空1～100字符；同需求重名409。项目可写、需求未取消，作用域和版本沿BusinessModulesService验证。成功data为 `{item, version}`；item 仅为已更新模块，version 为更新后的模块集合版本。完整列表及来源版本通过查询接口读取。保留原模块ID，不自动删除或重命名其他模块。

本接口无幂等键，未知结果不自动重放，保留输入并核对；409重新比较实际差异，不能只替换版本强推。

## 恢复

此操作无幂等键，禁止自动重放；保留草稿与未知结果，核对后由用户确认后续具体操作。 无权/归档停止，409保留草稿并核对实际来源，不自动扩权或改规则。详见 [通用协议](../protocol.md)。

<!-- contract-operation: developerUpdateBusinessModule; sha256: 6ab84c4d7d4295251d312fdca09b02e64a8b178f973910fabbe75662183371b7; hash-input: sorted operation JSON; source: server/openapi.json; checked: 2026-11-24 -->
