# BE-24 工作项精确状态场景回归

## 目标与边界

补足 state-review 的 ST-05/06/07/35/44/48/49/50/51，对应 REQ-004/014、AC-010/049/052/081/092/093/104/105。仅增加真实 HTTP/MySQL 回归，使用独立 scopedFixture 与租户数据；不修改业务状态语义、旧测试、生成契约或数据库迁移。

## 验收

关闭快照后的独立任务重开遇到另一 active 迭代清空归属；active 原归属重开保留；禁止 active→planned 和 planned→completed。快照任务在重开/移动后删除与新增工时并发仍不能删，工时关联不变。需求重开/移动后始终保留快照删除保护；终态任务取需求当前迭代或空，需求仍在 closed 迭代时 cancelled 任务重开拒绝。只重开迭代不拉回结转任务，随后重开需求只对齐执行态任务，不拉终态、不改任务状态。移动/创建/关闭三方并发后执行态任务与需求不分裂。

## 验证

新增 `server/test/work-item-scenarios.integration-spec.ts`，将 9 个场景组合为 5 个真实用例；场景映射随最终 JSON 结果提交。Typecheck 与新增文件 ESLint 通过。首次运行 4/5 通过；ST-51 在前置创建任务处返回泛化 409，未到状态断言，原始结果保留在 `work-item-scenarios-first-results.json`。按父任务协调，等待容量大事务结束后单独核对与完整复跑，不把前置失败解释为状态规则通过。

清理后 ST-51 单独复核 1/1 通过、全组 5/5 通过，分别保留 `work-item-st51-recheck-results.json` 与 `work-item-scenarios-pre-retry-results.json`。父任务将现有 `dbTransaction` 有限重试复用到纯数据库写入口后，当前源码再次全组 5/5 通过（报告测试耗时约 53.3s），最终结果为 `work-item-scenarios-results.json`。9 个 ST 逐项映射到实际通过用例、源文件行号和哈希，见 `work-item-state-scenario-mapping.json`。首次泛化 409 未捕获请求级原始 Prisma code，不能把另一个连接的引擎死锁记录直接当作该请求已证实根因；未修改或弱化任何业务断言。
