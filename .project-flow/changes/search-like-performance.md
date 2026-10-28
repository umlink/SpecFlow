# BE-24 单字及字面符号搜索性能

## 目标与边界

关联REQ-013、NFR-004/005、SRC-026，保留单字/纯符号LIKE兜底、精确total、当前权限与(updatedAt,id,type)稳定分页。保持2s语句预算，不引入持久缓存表/搜索服务，不静默截取搜索范围。

## 行为与验收

原结果/计数分别扫描全部有权任务，EXPLAIN ANALYZE实测每次150个项目、总20万次非覆盖回表约1.5s；两遍扫描使API约3.7s。LIKE改为一份窄匹配集合共享count与page，仅给limit+1候选读取正文/项目名称；即使该页为空仍返回精确total。全文检索保留原路径；项目归档内容仍可被有权成员搜索，已删评论/无效源不命中，特殊字符按原ESCAPE策略匹配。

## 契约与数据影响

接口/响应无变化，暂无新增迁移。当前授权移至搜索读事务内维持一致资格；所有候选与payload仍绑定tenant/project。统计刷新及MRR/BKA仅用于诊断，未提升预算或作为强制全表扫描补丁。

## 最小任务

保存原SQL/计数各自ANALYZE与HTTP基线 → 最小查询调整 → 原5项真实回归 → 保留20万任务/100万工时夹具容量复测与记录。

## 验证结果

原5项真实Fastify/MySQL回归通过，且增强覆盖LIKE三类型、零命中、并发编辑后旧游标空页仍精确total；TypeScript、目标ESLint、Prettier通过。原始回归结果见[evidence](../evidence/search-optimization-regression-results.json)。

保留20万任务/100万工时夹具上各10次全部HTTP 200：单字p95由3720ms降至1926ms，纯符号3721ms降至1877ms（约48%/50%改善），匹配集合只扫描一次；仍未达到1000ms目标，不能标容量达标。type=task额外容量检查同样计数2062、单次匹配扫描，未出现重复扫描或预算错误。将同一SQL的预算临时降为10ms作只读诊断，MySQL返回3024、Prisma P2010，证明底层查询实际终止而非返回部分/假空结果。

实际ANALYZE明确瓶颈是20万标题/正文非覆盖读取约1.5s；统计刷新、MRR/BKA、PK顺序现有secondary与常量IN路径均无合理真实改善，未将这些实验加入实现；不采用会损害多租户选择性的强制PRIMARY全表扫描，不增加未证明索引。基线、后测、计划及未达标说明见[validation](../evidence/search-optimization-validation.json)。后续根统一构建后的容量复测与部署资源验证仍需保留真实未达标边界。

执行策略参考[MySQL 8.0 derived table/CTE说明](https://dev.mysql.com/doc/refman/8.0/en/derived-table-optimization.html)，实际materialization/重用和截止均以本次CynosDB执行证据为准。
