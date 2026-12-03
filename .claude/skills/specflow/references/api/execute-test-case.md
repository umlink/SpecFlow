# 简短回写执行结果

- 方法与路径：`POST /api/developer/test-cases/execution-status`
- operationId：`developerTestCaseExecution`
- 性质：幂等业务写入；使用开发者 accessToken，服务端实时复核访问与对象规则。

## 固定请求模板

按[模板规则](../request-building.md#模板填值规则)填入原生值，省略未用可选字段。

```json
{
  "method": "POST",
  "path": "/api/developer/test-cases/execution-status",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "caseId": "{{caseId}}",
    "data": {
      "version": "{{version}}",
      "status": "{{status}}",
      "summaryMd": "{{summaryMd}}"
    },
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

## 来源、约束与结果

仅更新明确选定的用例。首次 data.version 取开始时确认的详情版本，后续只沿本次成功回写返回的版本续写；最终回写前回读发现第三方版本或采用来源变化时停止回写并比较变化，不能直接采用新 version 覆盖旧步骤的执行结果。该接口只校验用例版本，不提供跨需求/PRD 来源的原子执行认证。status 只能 pending/passed/failed。开始或未完成/阻塞为pending；实际观察到不符预期为failed；完整执行且全部预期满足才passed。平台没有运行中、跳过或阻塞枚举。summaryMd 为可选的1～1000字符精简摘要，Skill执行回写应提供：关键步骤与环境、实际结果、必要证据或未完成项；不含秘密及长日志。该接口不在平台代执行测试，结果为客户端自报，不冒充平台验证。

项目可写、需求未取消、用例active才可回写；状态、版本和摘要审计同事务保存。成功data为完整详情，摘要保留在test_case.execution审计记录。仅登记已有正式结果时核实执行基线与真实证据，直接提交已确认的最终结果。完整重跑时开始写pending与结果写入使用各自稳定键，按返回version顺序提交；最终结果须展示并确认。未知结果仅原参数原键恢复，不修改version后重放。旧幂等快照不回滚后续结果。

## 恢复

写前记录身份、原参和键。结果未知按[恢复规则](../protocol.md#写入记录与恢复)最多重放一次原请求。无权或归档停止，409 保留草稿并重读；成功后核对当前对象。

<!-- contract-operation: developerTestCaseExecution; sha256: 622017de6d661b7a6079826d5b7a415e518efa748c3d6dc6bf6b2227ebc72074; source: server/openapi.json; checked: 2026-11-24 -->
