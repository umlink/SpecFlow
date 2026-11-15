# 确认后创建测试用例

- 方法与路径：`POST /api/developer/test-cases`
- operationId：`developerCreateTestCase`
- 性质：幂等业务写入；使用开发者 accessToken，服务端实时复核访问与对象规则。

## 固定请求模板

按 [填值规则](../request-building.md) 替换原生值；projectId及对象ID均来自明确目标/实际读取，version是非负整数，稳定键为1～64个可见ASCII字符。删除未使用的可选字段；steps为原生数组，data/query/sources为原生对象，不把它们编码成字符串。不能直接发送占位符。

```json
{
  "method": "POST",
  "path": "/api/developer/test-cases",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "requirementId": "{{requirementId}}",
    "sources": {
      "requirementVersion": "{{requirementVersion}}",
      "prdVersion": "{{prdVersion}}",
      "modulesVersion": "{{modulesVersion}}"
    },
    "data": {
      "businessModuleId": "{{businessModuleId}}",
      "title": "{{title}}",
      "priority": "{{priority}}",
      "method": "{{method}}",
      "preconditionMd": "{{preconditionMd}}",
      "steps": "{{steps}}",
      "applicabilityMd": "{{applicabilityMd}}"
    },
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

## 来源、约束与结果

先展示候选清单和完整步骤并获得用户确认。sources 的 requirementVersion/prdVersion/modulesVersion 分别取业务模块查询的 sourceVersion/prdVersion/version；重读采用 PRD 修订与需求并确认一致，不能猜值。服务端在需求锁内校验三项版本，变化返回409；旧来源不能只换版本强推。

data.businessModuleId 必填，必须是同需求模块；assigneeId 可选，默认本人，只有用户明确选择且服务端验证为本项目有效成员才传入。title 1～200，priority P0/P1/P2/P3（不省略已确认值），method api/browser/script/manual；preconditionMd/applicabilityMd 可省略或明确 null，Markdown 最多100KiB。steps 为原生数组，1～30项，每项 action 1～8000、expected 4～8000，可选 stepId（1～64，字母数字下划线连字符），整组编码后最多16KiB，stepId不得重复；新步骤可由服务端生成ID。最多200个启用用例/需求。项目可写、需求未取消；单项原子，多个候选按顺序分别提交，不承诺整批原子。

成功 data 为完整详情；记录真实 ID 和独立稳定键并回读。保存当前来源快照引用，不另调平台模型。相同键重放返回原创建快照，不能据此认为对象现在仍存在；须回读当前状态，已删对象不会被重新创建。

## 恢复

本操作支持稳定键；记录原身份、完整参数与键。未知结果按通用协议最多一次原请求恢复，不更换版本或键；成功后读取当前对象，原幂等快照不代表当前状态。 无权/归档停止，409保留草稿并核对实际来源，不自动扩权或改规则。详见 [通用协议](../protocol.md)。

<!-- contract-operation: developerCreateTestCase; sha256: 3b134603c93deb12ceec77e6d0b558839218e892b9250febe9a8407e397fc0cd; source: server/openapi.json; checked: 2026-11-15 -->
