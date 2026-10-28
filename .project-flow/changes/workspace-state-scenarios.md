# 组织状态精确场景补测

## 目标与边界

关联REQ-001/011、B-01/02/03/09、AC-040/075/100及state-review的ST-13/14/31。仅增加独立真实HTTP/MySQL测试和验证证据，不改生产权限/状态规则，不把前端跨标签行为算作后端覆盖。

## 行为与验收

- ST-13：先单独停用普通组织成员，再停用/启用其组织；成员仍停用，旧token不能读项目。显式恢复成员后组织身份恢复，但旧项目授权与成员历史区间不复活，同一旧token仍不能读原项目。
- ST-14：待Owner领取组织在停用期间原邀请过期；启用恢复pending而非active，过期链接不能领取。平台重新生成并绑定目标邮箱；原邮箱不能消费新链接，目标账号领取后才激活组织并原子建立唯一Owner。
- ST-31：disable/remove两种撤权均覆盖。撤权真实获得组织排他锁后暂停；接受请求先读取旧pending邀请并完成真实账户校验，再等待组织锁。释放撤权后，接受在锁内重新读取已撤销邀请，不能恢复资格；restore不复活该链接，移除后必须发新邀请并仅以member重入，旧项目授权仍不恢复。

ST-31的active成员历史pending邀请为显式DB legacy夹具：正常API已禁止给active/disabled成员创建邀请，测试先验证该拒绝。passthrough spy只在原AccessService真实校验/加锁后暂停，不替换校验结果或注入业务成功；等待有3s上限，finally始终释放并等待请求结束。ST-14仅将该夹具邀请expiresAt移至过去，不修改进程时钟。

## 契约与数据影响

无API/DTO/迁移/依赖变化；独立账号、组织、项目、会话和邀请夹具，清理限定自身ID，含tenantId=null的平台操作审计。固定复用签发前的Bearer token验证实时资格，不依靠重新登录或新token。

## 最小任务

独立fixture与旧token验证 → 三场景四用例（ST-31两个动作） → 真实HTTP/DB自测及JSON证据 → 交由根代理合并ST映射。

## 验证结果

目标ESLint和全局TypeScript检查通过。独立真实Fastify/MySQL四用例4/4通过，场景合计21.67s：ST-13 5.21s、ST-14 4.41s、ST-31 disable 6.55s/remove 4.31s。执行时容量清理仅处理独立time_entries，未替换任何外部服务或业务规则，夹具清理完成。原始[结果](../evidence/workspace-scenarios-results.json)与[验证清单](../evidence/workspace-scenarios-validation.json)分别保留。

这些补充用例于首次全量回归之后新增，不冒充已进入该238项通过报告。ST映射由根代理统一整合；前端跨标签、浏览器菜单/交互及生产多副本不在本次后端验证内。
