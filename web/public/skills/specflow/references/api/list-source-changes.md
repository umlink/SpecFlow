# 分页读取需求变更

只读，组织由会话确定。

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

fromRevision 取用户明确的比较基线、已读历史快照的 contentChangeRevision，或[本轮开发已核对的内容修订](../requirement-changes.md#建立基线)。未知时不发增量请求，不能设 0 冒充已知。明确要求从最早记录查看或已核实基线为 0 时可取 0。

首页省略 afterRevision，未指定上界时省略 toRevision，由服务端固定到当前修订。续页保留 fromRevision、limit，toRevision 取首页 data.toRevision，afterRevision 取上一页 data.pageInfo.nextAfterRevision；不得跨需求复用。

成功 data 含 latestChangeRevision、fromRevision、toRevision、items、pageInfo；items 按 revision 升序，含来源种类/对象、动作、字段和时间。hasMore=true 才续读，nextAfterRevision 不得为空、重复或倒退；未读全时不称完整。区间越界拒绝；latestChangeRevision 超过固定 toRevision 表示有新变更，使用当前来源生成/保存前先核对新基线。查询不改变用户已读，不证明已分析全部历史。
