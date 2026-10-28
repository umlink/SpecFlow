# BE-17 审计读取与CSV导出

## 目标与边界

关联REQ-016、API§3/8，实现平台与租户脱敏审计分页及需求/任务/工时CSV。复用业务模块查询DTO和相同筛选；不提供审计额外导出、不补造历史。

## 行为与验收

平台仅tenant_id为空日志且当前平台管理员；组织仅当前Owner/Admin且tenant_id等于当前组织。工时导出仅当前项目管理者；需求/任务要求真实内容资格。CSV单元格公式前缀保护，分页100短事务、首字节前验权及预取、每批复验，流式背压不全量Buffer，硬5MiB或中途失败中断连接，不拼接错误JSON。批间采用当前数据与资格，非不可变快照。

## 契约与数据影响

GET /platform/audit-logs、T/audit-logs及P/exports/{requirements,tasks,time-entries}.csv。SQL执行预算与共享重查询名额，导出名额保持到流结束/DB在途结束。audit_retention_cleanup按180天、每批1000删除并续页，token同事务完成；默认无新表/依赖。

## 最小任务

审计读/清理 → CSV请求/筛选/流 → 真实HTTP/DB权限、同列表筛选、公式、背压/中断及保留期 → 质量检查。

## 验证结果

2026-10-28：真实Fastify/MySQL8项通过（12.8s）。覆盖平台/租户日志边界、旧元数据白名单、审计游标、CSV与实际任务列表同筛选、三类CSV/工时仅管理者/归档可读、公式及引号换行、暂停读取仍占共享名额、中途撤权中断、客户端取消释放、真实HTTP监听并读取首块后取消、真实Node流5MiB超限中断。180天清理单批1000并续页，测试将全部清理动作事务回滚，仅保留自己的fixture供最终清理，不删除共享历史。

全量typecheck，相关模块/测试ESLint、Prettier和git diff --check通过。CSV默认批100、最高100，逐批活数据口径（X-Export-Consistency: live-batched），无全导出不可变快照承诺；硬5MiB超限若已输出字节则中断传输，不提供伪完整CSV。AppModule注册与OpenAPI/前端类型统一由父任务集成；未进行浏览器、海量导出或部署压力测试。
