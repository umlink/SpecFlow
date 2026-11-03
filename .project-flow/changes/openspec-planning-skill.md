# OpenSpec 轻量规划 Skill 与已有需求任务创建

## 目标与边界

用户要求分析需求、拆解任务并写入平台，随后明确首版仅挂到已有需求、确认后批量创建任务。关联 REQ-003/004/005、V11-16，沿用 B-01/05/09/10。提供独立 `aiflow-planning` Skill 与一个受控 MCP 创建工具；不新建需求、不执行代码、不完成任务，不新增模型调用或编排平台。

当前 development.md 的“不引入 OpenSpec 工具”和单份 SDD 约定继续适用于 KRFlow 自身开发。新 Skill 在已有 OpenSpec 工程读取其规划产物，未初始化时采用单份轻量分析并明确没有使用 OpenSpec CLI，不自动初始化或维护第二套规格；原生初始化另须用户指定。OpenSpec 官方依据为 [Skills](https://openspec.dev/docs/skills) 和 [Schemas](https://openspec.dev/docs/customize-schemas)。

## 行为与验收

- 读取组织/项目、已有需求正文/验收标准、选定PRD、完整任务分页，必要时读评论/状态历史；分析目标、范围、歧义、覆盖与增量任务。先展示可验收任务清单与字段，不因分析请求自动写入。
- 用户确认具体清单后调用 `create_requirement_tasks`，每批1～8个，创建待办；负责人仅未分配或令牌本人，迭代继承需求。不接受需求/项目状态、任意负责人、父任务或附件写入。
- 固定需求版本、采用PRD版本及全部既有任务ID/版本；提交前实时重验资格、归档和来源，变化拒绝并重新分析/确认。同名或批内重复拒绝；已取消需求拒绝，已完成需求沿用现有明确确认规则。
- 一个短事务内复用 TasksService 创建和既有历史/通知/审计；同批全部成功或回滚。同一令牌、原键、原参可恢复原创建结果；换参/换令牌拒绝重放。返回原创建快照及 replayed，客户端回读当前详情，不将导入视为执行完成。
- 不把 OpenSpec checkbox、模型输出或 confirmed 布尔值当人类确认。外部宿主负责展示与确认，服务端承担真实权限、版本、幂等、原子性和范围限制。

## 契约与数据影响

新增 MCP `create_requirement_tasks`，现有组织 developer PAT 在项目成员权限内可调用；接入文档明确新增的创建范围，不复用测试执行授权。无新增REST、表、迁移或依赖。新增静态 `/skills/aiflow-planning/SKILL.md`，通过接入文档提供安装方式，不改变现有开发Skill入口或公共教程数据库。

## 最小任务

1. DTO/批量创建服务/MCP工具，复用权限、任务和事务服务。
2. 真实 Fastify/MySQL 验证创建、重放、来源冲突、越权及回滚。
3. 编写并校验独立 Skill，同步契约、规格、接入与交付记录。

## 验证结果

- `corepack pnpm typecheck`、6个改动/新增TS文件的限定 `eslint --max-warnings 0`、源码/测试/新Skill/接入文档/本说明的Prettier检查通过；共享长文档仅检查本轮片段，保留历史格式。
- `corepack pnpm exec vitest run --config vitest.config.integration.ts test/developer-planning.integration-spec.ts`：真实Fastify/专用 `krflow_test`，9项通过。覆盖两种负责人、迭代继承、8任务批量、原快照重放、异参/异令牌同键冲突、需求与任务集合版本、PRD修订/越界、NFKC同名、取消/完成/关闭迭代、严格字段/越权/归档/撤权、晚期失败回滚和并发。
- 首轮7通过/2失败：拒绝路径断言误用FORBIDDEN，实际既有约定为NOT_FOUND；另一次并发验证发现权限查询先建立RR一致性快照，后等待项目锁仍可能读旧任务集合。任务集合和重放存在性改为 `FOR SHARE` 当前读，保持项目→迭代→需求顺序；9项整轮复测通过。此项是本次新用例的修正，不代表生产容量或全仓并发验收。
- `corepack pnpm exec vitest run --config vitest.config.integration.ts test/developer-access.integration-spec.ts test/developer-task-writeback.integration-spec.ts`：2文件35项回归通过，含27工具/15只读的真实发现。与9项专项为独立运行，不合并成一次全量结果。
- `corepack pnpm test`：20文件79单元通过。`LOG_LEVEL=silent corepack pnpm openapi:check`（含Server生产构建）、Web `corepack pnpm api:check` 通过；REST快照及生成类型不变。
- Web `corepack pnpm build` 通过，仍有既有大chunk提示；产物 `dist/skills/aiflow-planning/SKILL.md` 与源文件逐字节一致。首次构建缺失已声明的 `@tanstack/react-table`，按已有锁文件执行 `CI=true corepack pnpm install --frozen-lockfile` 恢复本机依赖后通过，未改变依赖声明或锁文件。
- `quick_validate.py web/public/skills/aiflow-planning`、新增共享文档链接/进度JSON和 `git diff --check` 通过。

共享更新为当前spec、api-contracts、delivery-status-sync、progress.json及本说明；Server README和接入文档同步27工具（15只读、12写入）及安装方式。保留根README既有用户修改，未修改既有开发Skill或用户客户端配置。

当前机器未安装OpenSpec CLI，未执行原生OpenSpec初始化/产物生成/存储模式或真实模型/宿主对话；Skill结构和后端真实MCP行为不替代这些验收。无页面交互修改，未运行浏览器；本次按用户授权提交并推送；未迁移、重启运行中的开发服务或部署。平台实际服务需发布本轮源码并刷新工具发现，客户端需安装新规划Skill后才可使用。
