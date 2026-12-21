# 按需同步需求

只读。按[需求缓存](../cache.md)取已验证的本地版本。同一需求同一核对节点只发一次，主执行者共享结果。

先复用[兑换](exchange-token.md)的 capabilities。明确返回列表但缺少 `requirementSync` 时，提示升级服务端并停止依赖同步的步骤。字段缺失的旧平台仍按原路径直接发本次业务请求。字段存在但格式不合法时停止依赖步骤。不探测接口、不重新登录，不影响普通查询。能力标识不能代替实时授权。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/sync",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "requirementId": "{{requirementId}}",
    "known": {
      "requirementVersion": "{{requirementVersion}}",
      "treeVersion": "{{treeVersion}}",
      "contentChangeRevision": "{{contentChangeRevision}}",
      "taskSetHash": "{{taskSetHash}}",
      "codingRulesVersion": "{{codingRulesVersion}}"
    }
  }
}
```

项目与需求取已核实的 UUID。known 各字段独立可省，首次无可用数据时省略整个 known。版本用原生非负整数，0 有效。taskSetHash 原样传服务端返回的 64 位小写十六进制串，不以数量、时间或本地摘要代替。

## 合并与使用

核对成功外壳、projectId、requirementId，每次采用实时 projectStatus，archived 停止开发和写入。data.current 含上述五项。用下表将 data.changes 合入本次发送 known 所对应的同一份快照。

| known 与 current 的比较项 | 缺失或变化时返回的完整模块 | 用途                                                                                                                                       |
| ------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| requirementVersion        | requirement                | id、version、code、title、status、priority、iterationId、assigneeId、descriptionMd、acceptanceCriteriaMd、clarifications。只采用已确认决议 |
| treeVersion               | resources                  | PRD 与交互稿目录，按 category 和 nodeType 区分。正文另按需读取                                                                             |
| taskSetHash               | tasks                      | 全部关联任务含取消项，含 id、version、code、title、status、priority、iterationId、parentTaskId、assigneeId                                 |
| codingRulesVersion        | codingRules                | version 和完整 contentMd，按[项目 AI 引导词](get-project-coding-rules.md)处理                                                              |
| contentChangeRevision     | 无独立模块                 | 比对[已采用基线](../requirement-changes.md)，需要历史差异时才查变更                                                                        |

返回的模块整体替换，空列表、空串、可空字段的 null 都清除旧值。同步返回的 codingRules.contentMd 必须为字符串，未配置时为 V0 空串。仅发送过且与 current 相等的模块允许沿用。检查需求 ID/版本、规则版本、集合 ID 唯一和必需字段。changed=false 也要核对范围与状态，changed=true 可能仅内容修订变化。不能从 changed 推断有无业务影响。缺失必需模块或命中后副本不可用时，按[并发与发布](../cache.md#并发与发布)仅省略失效项补取一次，其他模块用本次已完整校验的结果和对应版本参与比较。仍不完整则停止依赖步骤。身份或对象不符直接停止。

413 时本轮对该需求改用[需求上下文](get-requirement.md)分页，按需核对缺失的引导词，复用本节点已核验的规则和 PRD，不发布残缺缓存，超过 1000 项停止导入。其他错误按[协议](../protocol.md#错误决策)处理。服务端尚未部署本接口时说明版本要求并停止依赖步骤，不探测替代路径。
