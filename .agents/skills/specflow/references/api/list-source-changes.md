# 分页读取需求变更

方法：POST；鉴权：工具内部注入开发者 accessToken；JSON 请求，组织由会话确定。按 [协议](../protocol.md) 和 [填值规则](../request-building.md) 复用传输。以下 method/path/auth/format 为元数据，仅发送 body。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/changes/query",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "requirementId": "{{requirementId}}",
    "fromRevision": "{{fromRevision}}",
    "toRevision": "{{toRevision}}",
    "afterRevision": "{{afterRevision}}",
    "limit": 100
  }
}
```

## 来源、结果与边界

fromRevision 取用户明确的比较基线或已读历史快照的 contentChangeRevision；未知则停止，不能设 0 冒充已知。明确要求从最早记录查看时可取 0。首页省略 afterRevision；toRevision 可省略，由服务端固定到当前 revision。续页保留 fromRevision、limit，toRevision 取首页 data.toRevision，afterRevision 取上一页 data.pageInfo.nextAfterRevision；不得跨需求复用。

成功 data 含 latestChangeRevision、fromRevision、toRevision、items、pageInfo；items 按 revision 升序，含来源种类/对象、动作、字段和时间。hasMore=true 才续读，nextAfterRevision 不得为空、重复或倒退；未读全时不称完整。区间越界拒绝；latestChangeRevision 超过固定 toRevision 表示有新变更，使用当前来源生成/保存前先核对新基线。查询不改变用户已读，不证明已分析全部历史。

<!-- contract-operation: developerRequirementChanges; sha256: ede45fa988bc2f2f5993bd11a4a6d1158c75366b856cd53990e2fb191b7aaa04; source: server/openapi.json -->
