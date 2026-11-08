# 简单 SDD 与跨仓开发约定

- 适用：AIFlow，2026-10-28。产品规则以 [spec](spec.md) 为准，工程选型以 [技术基线](tech-selection.md) 为准。
- 这是本项目约定；前端参考阿里 F2E 与 React 资料，后端参考 NestJS 官方。目录和工作流是结合本项目的裁剪，不宣称某家公司或官方提供了这套完整架构。
- 具体规范：[前端](../web/docs/development.md)、[后端](../server/docs/development.md)。

## 1. 简单 SDD：规格 → 最小实现 → 验证

| 情况 | 最小处理 |
| --- | --- |
| 已有规则内的样式/单点缺陷 | 关联原 REQ/AC，说明原因和验证结果；不另起完整 PRD |
| 新功能、契约/权限/状态变化、跨仓变更 | 在 `.project-flow/changes/<slug>.md` 写一份小说明，包含下方五项；没有工作流 CLI 前置条件 |
| 与有效产品规则冲突 | 列出冲突、建议及业务影响；先核实用户是否已授权改变该规则，再同步规格，不能让代码静默替代需求 |

一份说明足够，不并行维护 proposal/design/tasks 三套同义文档；当前不引入 OpenSpec 工具。按需创建 changes 目录，历史规格放 history，不在历史文件改当前要求。

```markdown
# <变更名称>

## 目标与边界
解决什么；不覆盖什么；关联 REQ/AC。

## 行为与验收
正常路径、一个关键失败路径；涉及状态时写当前→动作/条件→目标及禁止路径。

## 契约与数据影响
受影响路由/API/字段、权限、旧数据或迁移；无则写无。

## 最小任务
按依赖列出后端/契约/前端的实际任务，涉及哪边就写哪边。

## 验证结果
实际命令/场景、结果和未执行原因；完成后更新，不预先勾选。
```

用户已授权的清楚任务不重复等待形式批准；小说明服务于实现与验收。新业务决定与不可逆操作仍按用户实际授权处理，不从模板推导授权。

## 2. API 契约：一条来源链

1. `server/` 的 Zod schema/响应定义及真实 Controller 是 API 来源；NestJS 12 原生 Standard Schema 校验/序列化与 Swagger 12 共用 schema，导出 `server/openapi.json`，覆盖路径、operationId、成功/错误响应和鉴权。
2. `web/` 从确定的 OpenAPI 快照生成 `src/lib/api/schema.d.ts`，用 openapi-fetch 调用；生成文件标明输入版本/摘要，不手写接口副本或从后端源码跨仓导入。
3. 跨仓改接口时同批交付 DTO/Controller、OpenAPI 快照、前端生成类型、调用与验证。先确定契约再并行实现页面，不依赖运行中的线上接口才能生成类型。
4. Mock 使用同一契约和独立开关，仅开发/测试启用；不把模拟权限、统计或静态成功响应作为完成真实功能的证据。

成功与失败统一使用外壳：成功 `{code:0,data,message:"OK",success:true,requestId}`，失败 `{code,data:null,message,success:false,requestId,errors?,aiRequestId?}`；业务对象/列表放在 `data`。普通 JSON POST 成功统一为 HTTP 200；显式异步 202、无正文 204、CSV/附件流和健康检查保留各自状态，其中 204、原生流和健康检查不套壳。HTTP 状态保留真实 4xx/5xx，不把失败包装成 200。`code` 为数字业务码，内部稳定英文码集中映射；`requestId` 是 HTTP 追踪号，AI 错误另用 `aiRequestId`。实际形状以导出的 schema 为准，统一由后端拦截器/过滤器生成、前端请求层解包，不在页面各猜一套。

ID 使用字符串；事件时刻传 ISO 8601 UTC；工作日期/截止日期传租户日历日期字符串；工时按精确十进制/整数最小单位处理后再按契约序列化，不能靠浮点误差决定步长或日上限。状态码值只定义一次并由契约传播，中文标签由 UI 映射。

更新/状态动作携带对象版本及必要幂等标识；400 代表参数错误，401 仅用户认证失败，403/404 表达无权，409 区分版本冲突与状态冲突，429 表达限流。具体动作路径与字段在该功能变更说明中确定，不为所有业务预建 CRUD/action 框架。

## 3. 验证要求与命令

前后端已建立独立 package.json 和 lockfile，当前由根 Git 仓库管理。已实现命令以各 package.json 为准；数据库与演示数据命令随持久化用例建立，不设置占位成功脚本。初始化验证见 [执行记录](changes/framework-bootstrap.md)。

| 范围 | 目标脚本 | 必须验证的内容 |
| --- | --- | --- |
| 两应用 | `lint`、`typecheck`、`format:check`、`build` | 前端 ESLint 9/后端 ESLint 10 flat config、TS strict、Prettier、实际生产构建 |
| web | `dev`、`test`、`test:e2e`、`api:generate` | Vitest/RTL 的关键交互，Playwright 相关主流程，契约类型生成 |
| server | `start:dev`、`test`、`test:e2e`、`openapi:export` | CLI 默认 ESM/Vitest、真实 Fastify HTTP 行为与契约导出；MySQL 集成随持久化建立 |
| server 后续 | `db:migrate:dev`、`db:migrate:deploy`、`seed:demo`（未建立） | 开发生成迁移、部署应用已提交迁移、独立演示数据幂等 |

- 每应用执行自己的 pnpm 命令并维护自己的 lockfile；根目录不建统一应用 package，不自动改变 Git 布局或引入 monorepo 构建系统。
- 先运行本次必要检查；权限/状态/工时修改至少覆盖一个拒绝路径及真实持久化，跨租户和并发不变量用针对性集成测试验证。
- 验证范围例外（2026-11-08）：样式微调或小功能调整不必运行全量 `test`/`build`；按改动范围执行 typecheck、改动文件 lint/format、受影响单测与关键交互即可，并如实记录未运行的全量项。新功能、契约/权限/状态变化、跨仓变更、发布前或用户明确要求时仍按上表完整执行；这条只缩小检查范围，不降低「检查真实执行、未执行不得标为通过」的要求。
- UI 修改检查当前设计的三档桌面视口；仅单元测试不替代关键交互或视觉核对。文案/纯文档改动验证结构与链接即可。
- API 导出须与实际 schema 一致，类型生成可复现；导出过程不访问真实 AI/七牛或生产业务数据。私有云凭据和测试容器缺失时如实记录验证限制。
- 格式配置已随规范写入各仓；ESLint、scripts、测试与生成器随应用初始化落实。不得创建空测试、固定返回成功或禁用规则来满足命令名称。

## 4. 初始化顺序

按首次实现任务落地：固定 Node/pnpm 与依赖版本 → 最小入口和配置 → lint/typecheck/build/test → 验证 Zod/Swagger/Fastify 兼容 → 最小 API 契约生成 → 一个有权限和错误反馈的页面纵向切片。按需加目录，不生成尚无用例的空模块。

共享 `.project-flow` 文档位于应用目录之外，当前也由根 Git 仓库管理；交付清单必须含共享规格变更。以后独立拆仓时仍保留这份跨应用交付要求。
