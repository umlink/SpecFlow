# 确认后创建测试用例

幂等业务写入。

## 固定请求模板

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
      "modulesVersion": "{{modulesVersion}}",
      "snapshotId": "{{snapshotId}}"
    },
    "data": {
      "businessModuleId": "{{businessModuleId}}",
      "title": "{{title}}",
      "priority": "{{priority}}",
      "method": "{{method}}",
      "preconditionMd": "{{preconditionMd}}",
      "basisText": "{{basisText}}",
      "steps": "{{steps}}",
      "assigneeId": "{{assigneeId}}"
    },
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

## 来源、约束与结果

先展示候选清单、每条依据和完整步骤并获得用户确认。`sources.snapshotId` 取生成该用例时实际采用的 [来源快照](get-source-snapshot.md)。requirementVersion/prdVersion/modulesVersion 分别取生成时业务模块查询的 sourceVersion/prdVersion/version。提交前复核四项，服务端在需求锁内复核，任一变化返回 409；先重新核对来源和用例再提交。

新请求必须包含 `sources.snapshotId` 和非空 `data.basisText`。依据为 1～300 字纯文本，去除首尾空白，写清采用的资料位置及决定预期的规则。已确认的需求验收规则可以独立作为依据。缺字段返回 400。已成功的旧请求按原参数和键恢复，无需补填新字段。

data.businessModuleId 必填，必须是同需求模块；assigneeId 可选，默认本人，只有用户明确选择且服务端验证为本项目有效成员才传入。title 1～200，priority P0/P1/P2/P3（不省略已确认值），method api/browser/script/manual；preconditionMd 可省略或明确 null，Markdown 最多100KiB。steps 为原生数组，1～30项，每项 action 1～8000、expected 4～8000，可选 stepId（1～64，字母数字下划线连字符），整组编码后最多16KiB，stepId不得重复；新步骤可由服务端生成ID。最多200个启用用例/需求。项目可写、需求未取消；单项原子，多个候选按顺序分别提交，不承诺整批原子。

成功 data 为完整详情；记录真实 ID 和独立稳定键并回读。保存当前来源快照引用，不另调平台模型。相同键重放返回原创建快照，不能据此认为对象现在仍存在；须回读当前状态，已删对象不会被重新创建。

## 恢复

按[写入恢复](../protocol.md#写入记录与恢复)处理。成功核对当前对象，409 保留草稿并重读。
