# BE-06 同事务通知与任务调度核心

## 目标与边界

关联REQ-010/012、B-11及NFR-006。复用MySQL jobs核心，提供同步事务通知emit和单一@nestjs/schedule周期触发；没有BE-16通知读取/已读HTTP接口，不预建云任务处理器或任务中心。

## 行为与验收

调用者传真实事件ID和完整候选接收矩阵；服务去重、排除操作者、过滤当前账号/组织/项目资格，并以个人偏好优先组织默认判断。评论与@重合时只按mention类型及其偏好，不回退普通评论；成功周报仅发起人，不排除其本人。通知和业务同tx写入/回滚，重复真实事件唯一键去重。调度器只触发jobs回收和有限执行，不维护另一套内存业务状态。

## 契约与数据影响

导出NotificationEvent和NotificationsService.emit(tx,event):Promise<number>；无新API或迁移。任务处理器通过固定类型注册，payload和业务资格由具体处理器重验。保留既定清理/重试和状态语义。

## 最小任务

事件类型和通知写入 → 固定类型任务注册与schedule → 真实MySQL原子/去重/偏好/资格测试 → 质量验证。

## 验证结果

- `vitest run --config vitest.config.integration.ts test/jobs.integration-spec.ts test/notifications.integration-spec.ts`：独立krflow_test真实MySQL 19项通过（jobs 11项、通知8项），包括调度test环境不取任务/退出停止、真实handler注册、同事务回滚、真实资格过滤、重复事件/接收人、mention优先不回退、个人覆盖组织默认、归档/无源不发、周报发起人及当前截止负责人。
- 本模块与测试ESLint、Prettier、`git diff --check`通过；最终全量`tsc --noEmit`通过。
- 运行环境Node24.22.1/pnpm10.33.4、CynosDB 8.0.30独立测试库；测试只清理本文件生成的记录，不reset/drop。没有宣称MySQL8.4、双Compose副本、真实七牛或完整提醒日期边界通过。
- 已使用@nestjs/schedule 12.0.2（由父任务安装），由父任务统一注册ScheduleModule.forRoot、JobsModule及NotificationsModule。调度器每秒触发回收与空闲单槽执行；测试环境tick立即返回；后续提醒/清理处理器由各业务用例注册，不创建空handler。
- 无新增HTTP接口或OpenAPI操作；BE-16通知读取/已读/偏好HTTP及提醒日期规则仍待后续。BE-06的同事务写入核心与数据库执行核心已具备，不把后续能力标为完成。

