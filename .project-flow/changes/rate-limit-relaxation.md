# 放宽附件/重查询/AI 并发闸门

状态：已实施并通过 typecheck/lint/单测（45 项）。日期：2026-10-30。

## 目标与边界

用户反馈限流过于苛刻，实际使用中多人同时上传、页面多张内嵌图、并行仪表盘即触发 429。本轮仅调整三处进程内并发闸门的数值与租户计数结构；不改登录失败锁定、AI 月度 token 配额、HTTP 路由限流等安全/成本边界。无数据库、契约变化。

## 调整明细

| 闸门 | 原值（全局/每租户） | 新值 | 文件 |
| --- | --- | --- | --- |
| 附件上传并发 | 2 / 1 | 8 / 4 | attachments.service.ts `slot()` |
| 附件下载并发 | 4 / 2 | 32 / 16 | 同上 |
| 重查询准入（搜索/报表/导出/insights/迭代统计） | 2 / 1 | 6 / 3 | common/utils/query-budget.ts `runHeavyQuery()` |
| AI 请求并发 | 2 / 1 | 4 / 2 | ai.service.ts `claim()` |

- 数值依据：重查询上限 6 为 `DATABASE_URL connection_limit=10` 留 40% 余量；AI 并发同时受上游服务商与月度配额约束。
- `query-budget.ts` 与 `ai.service.ts` 的租户计数由 Set 改为 Map，支持每租户多并发；释放路径保持幂等。

## 保持不变

- 登录失败锁定（10 分钟窗口、按账号 10 次/IP 100 次）——防爆破安全机制
- AI 月度 token 配额（`aiMonthlyQuota`，租户可调）
- HTTP 路由限流（register 10/min、login 60/min、改密与恢复 10/min）
- 闸门仍为实例内存计数，多副本容量 = 单副本 × 副本数

## 验证

- `pnpm typecheck`、定向 eslint、`pnpm test`（10 文件 45 项）通过；无测试断言旧限额值。
- 后端 watch 重编译并成功重启，新限额即时生效。
