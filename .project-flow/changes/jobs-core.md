# MySQL jobs 执行核心（BE-06 子项）

## 目标与边界

关联 REQ-010、NFR-006 和架构 §5.3。实现多副本竞争领取、持久执行权、过期回收与同事务完成；不新增表、HTTP任务中心、通用消息队列或定时器。通知业务及云处理器属于后续任务，本项不代表整个BE-06完成。

## 行为与验收

pending到running只在短事务内领取，执行标识和固定到期时间先落库；执行事务外进行。完成/失败必须仍为running、相同token且未过期。过期按最大尝试次数重排或失败，旧执行者不能覆盖新执行；每副本执行槽1，不能提前多领到本地等待。涉及通知/审计的最终DB副作用与任务完成可同事务提交，执行权丢失整体回滚。

## 契约与数据影响

无新API/迁移，复用jobs表。类型化处理器自行校验payload与当前业务作用域/权限；基础运行器不作管理员bypass。超时AbortSignal不代表外部调用已经停止，不提前释放执行槽；外部操作须自身可取消/有界且幂等。

## 最小任务

JobsService → 真实MySQL竞争/超期/原子性测试 → 类型与lint/格式检查 → 后续由已选@nestjs/schedule触发，不另建第二套定时器。

## 验证结果

- `vitest run --config vitest.config.integration.ts test/jobs.integration-spec.ts`：独立krflow_test真实MySQL的10项集成测试通过，涵盖双worker竞争、跳过锁行、租约回收/旧token、重试耗尽、原子完成/回滚、事务外执行、执行槽/Abort与错误脱敏。测试只删除本文件生成的jobs fixture，没有reset/drop。
- `tsc --noEmit`、本模块及测试的ESLint、Prettier检查、`git diff --check`通过；执行日志补充后再次运行局部ESLint及10项真实DB测试，均通过。
- Node24.22.1/pnpm10.33.4，测试库为现有CynosDB 8.0.30；没有把该结果当作MySQL8.4/双Compose副本/性能验收。
- 不新增业务HTTP路由，因此不改变OpenAPI；尚未接入@nestjs/schedule、云删除/提醒/审计保留实际处理器或完整通知业务。通过有限映射注册的类型化handler在execute阶段校验payload，具体业务handler须重验当前资格，完成回调仅允许数据库副作用；重复外部删除仍须由handler保证幂等。
- JobsModule依赖DatabaseModule并导出单例JobsService。后续调度器先调用recoverExpired，再按空闲执行槽调用runOnce；stop阻止新领取。在途任务重启不承诺续跑，超期由MySQL回收。

后续BE-06已补JobsScheduler单一schedule触发与处理器注册，见[通知与调度核心](notification-core.md)；最终jobs集成11项通过，包含test环境不领取和退出停止，原有10项均保持通过。
