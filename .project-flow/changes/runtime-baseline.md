# 新版本技术基线同步

## 目标与边界

SRC-023：最终开发前复核发现技术文档与初始化版本不一致，用户授权“那就同步改为新版本”。按现有 package/lockfile 和本机安装版本同步规范；保留其他任务正在进行的框架、UI 预览及未提交变更。本轮没有修改应用代码、依赖或锁文件。

关联 NFR-001 和全部 REQ 的工程前置条件；17 REQ、99 个有效 AC、38 个状态场景、35 张逻辑表保持。spec r12 / architecture r4 / backend-tooling r4 / tech-selection r4 / version-compatibility-review r2；design r5、API r3、data-model r4 的业务规则继续有效，无需因技术文案同步增加业务版本。

## 行为与验收

- 采用 NestJS 12.3.2 / Fastify 5.12.7 / Swagger 12.0.5、后端 TS 6.0.3/ESM、前端 TS 5.9.3、两端 Vitest 5.0.5。
- Node 当前固定 22.23.4，pnpm 10.33.4；最低 Node 22 LTS 仍须满足各依赖具体小版本下限。web ESLint 9，server ESLint 10。
- 后端 Zod 4 schema 经原生 Standard Schema 输入校验/输出序列化及 Swagger 生成 OpenAPI；web 从快照生成类型并检查一致性。未知字段须拒绝，未实现的就绪接口返回 404。
- 历史候选建议移入快照，不能再按旧 Nest 11/统一 TS 5/Jest 建立工程；未采纳的其他主版本继续作为候选。

## 契约与数据影响

无业务 API、权限、状态、迁移或表结构变化。保留内置提示词正文和此前六项闭环修正；未扩大产品范围。历史文档和验证报告保留原始摘要，当前输入摘要见 [本轮核对](../evidence/runtime-baseline-validation.json)。

## 最小任务

1. 核对现有 package、lockfile、已安装版本及已有规范，保留并发更新。
2. 同步 NFR-001、技术选型、架构链路、工具约定及当前兼容性记录，保留旧版本快照。
3. 执行当前最小框架的类型/HTTP/契约检查，更新 progress 中的版本与摘要，不将其作为业务完成证据。

## 验证结果

| 实际命令 | 范围 | 结果 |
| --- | --- | --- |
| `pnpm typecheck` | server / TS 6 | 通过 |
| `pnpm test:e2e` | server / Vitest 5 / Fastify inject | 4 项通过：存活探针、严格输入拒绝及敏感值不回显、未实现路由404、真实OpenAPI3.1及错误媒体类型 |
| `pnpm typecheck` | web / TS 5.9 | 通过 |
| `pnpm api:check` | web / 生成 API 类型与快照 | 通过 |

文档检查包括版本声明、REQ/AC/状态场景数量、六项规则保留、本地链接/表格与 progress 摘要；详情见 JSON 证据。本轮没有执行应用完整 lint/build/浏览器验收；框架初始化任务独立记录其实际结果。MySQL/Prisma、业务权限/状态并发、七牛/AI、部署/性能均未验收。

### 最终产品复核的剩余问题

确认仍有一项数据设计缺口（本轮版本同步未修改）：data-model §6.2 的 estimate_hours/actual_hours 合计为 DECIMAL(8,2)，上限999,999.99h。10,000个合法100h估算任务的合计为1,000,000h，已超出；任务数仍在NFR-005的20万目标内。实际工时同样可能超出：300成员×365天×12h=1,314,000h，仅109,500条记录，低于100万工时容量且每人每日未超过24h。规格未限制迭代任务数或跨度以排除这些情况，关闭时快照原子写入可能失败。

最小建议：扩大这两个聚合字段（如DECIMAL(12,2)），同步精确十进制契约说明，并在真实MySQL中覆盖超过1,000,000h的关闭快照用例；不增加表、归属系统或汇总服务。此项关联REQ-014/017、AC-050/081/101、NFR-005。它与框架版本升级无关，尚未修正，不据此宣称已完成全部开发前收口。
