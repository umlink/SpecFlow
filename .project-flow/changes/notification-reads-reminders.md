# 通知读取、个人偏好与截止提醒（BE-16）

## 目标与边界

关联 REQ-012、B-01/B-09/B-10/B-11、AC-042/043/044/045/098/103、API §8 和架构 §5.3。依赖 BE-06 已验证的 emit/Jobs 与真实 Access/数据表；不等待 Workitems HTTP。保留原 `NotificationsService.emit(tx,event)` 接收矩阵与事务契约。BE-11 状态和 BE-12 评论完成后仍须执行新增业务事件联动回归。

## 行为与验收

- 列表只读本人当前组织，支持类型、未读/已读、游标，默认20/最多100；同一事务读视图计算精确 total。单条 SQL 以当前项目资格与真实来源文档投影 available，失权、源删、评论软删或其父对象删均只返回不可用占位；title/body/target 均 null，不发出旧深链。归档文件仍可读的规则同样适用于历史通知来源。
- 单条已读与当前组织全部已读均为单向变化，重复操作不覆盖 readAt；其他用户/其他组织记录不变。源不可用占位仍可读且计入本人的未读数。
- 六类偏好默认开启，组织默认只影响未设个人偏好者。PUT 显式保存个人六个开关，之后组织改默认不覆盖；严格拒绝 userId/tenantId 等扩展字段，不删除已有通知。
- 每分钟以唯一 dedupe key 登记持久 scan。每批200任务、稳定 tenant/project/task 游标，续页与本批 task jobs 及 scan job 完成同事务；不全量加载全部租户任务。MySQL 根据 tenant→project→任务到期组合索引限制日期范围，再以 Temporal 精确筛选当地 D+1 零点。
- task handler 在 Jobs 最终事务先锁账号、组织/设置/成员、项目/成员、任务；重验当前负责人、当前截止日、执行态、资格、未归档及 0<dueAt-now≤24h，再调用既有 emit。任务/负责人/截止日期去重不含时区，改时区不重复已发提醒。无负责人/完成/取消/过期/失权不补发；系统提醒不因接收人也是操作者而排除。
- `@js-temporal/polyfill` 0.5.1 仅用于严格当地日历零点转换，先对日历日期加一天再转换时区，覆盖 DST 23/25小时和整日跳过，不以“加24小时”替代日历。
- 固定 `job_retention_cleanup` handler 每批200清除超过7天的 succeeded jobs；failed/pending/running 与新成功保留。续批与当前任务完成受同一 runToken/租约 CAS 保护，旧 worker 不得落通知或清理结果；不引入通用任务中心。

## 契约与数据影响

无迁移；在既有 job type enum 增加上述实际清理类型。Notification module 导入 Database/Access/Jobs，注册读取 Controller 和提醒/清理 handler，原 emit 方法未变。

| 路由                                   | 输入 / 响应                                                                               |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| GET `T/notifications`                  | `type?,unread=true/false?,cursor?,limit?` →`{items,total,pageInfo:{nextCursor,hasMore}}`  |
| GET `T/notifications/unread-count`     | →`{count}`                                                                                |
| POST `T/notifications/:id/read`        | 本人当前组织 →204                                                                         |
| POST `T/notifications/read-all`        | 只当前组织 →204                                                                           |
| GET / PUT `T/notification-preferences` | 六布尔开关对象：`task_assigned,status_changed,comment,mention,due_reminder,weekly_report` |

列表项为 `id,type,available,title,body,target,readAt,createdAt`；target 为 `{projectId,documentType,documentId}` 或 null。列表/偏好读取为 private no-store；通知正文不包含模型/存储密钥。OpenAPI/前端类型由根开发任务统一导出。

## 最小任务

读取/单向已读/偏好 → 数据库有界 scan/任务 handler/7日清理 → 真实 HTTP/MySQL 拒绝、并发、租约与日期边界测试 → 导出契约 → BE-11/12 联动回归。

## 验证结果

- `pnpm test:integration test/notification-reads.integration-spec.ts test/notifications.integration-spec.ts test/jobs.integration-spec.ts`：29/29 通过（40.54秒，新模块10、原通知8、原 Jobs11）。全部使用独立 krflow_test，不 mock 数据库；清理全局 handler 的测试先断言过滤条件不涉及其他 fixture，再只清本文件标记的记录。
- 覆盖：本人/组织列表与精确游标、源/资格占位、不可用通知已读、readAt 单向、个人偏好优先、外字段拒绝、0/24小时和 DST/跳日、两事务同事件仅一通知、改时区不重复、当前负责人/归档/终态/资格/偏好重验、旧 runToken 全事务回滚、200条续页持久游标和多生产者 dedupe、成功7日清理不丢失败记录。
- 并发测试预热两个真实测试池连接；远程冷 TCP 建连可能超过既有200ms事务准入预算，未通过放宽生产预算掩盖连接等待。最后响应对齐通用 pageInfo 契约后，本模块10/10再次通过（22.50秒）；全量 typecheck/build、定向 ESLint/Prettier 和 diff 检查通过。
- 当前每实例共用既有单执行槽；每秒 Jobs poll 在750ms预算内顺序 drain 最多20个任务，保留无重叠执行与等实际handler结束后释放。测试证明数据库并发/幂等，不声称 Compose 多副本吞吐或 NFR-005 满容量提醒已压测；大量同日截止任务和云清理混合队列容量/时效仍需负载演练，不把29项功能测试视作该性能目标通过。
