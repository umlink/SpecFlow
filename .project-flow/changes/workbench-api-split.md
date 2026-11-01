# 工作台模块接口拆分

## 目标与边界

工作台原聚合接口把概况、本人需求、缺陷摘要和最近动态串行放在一次请求中，任何一个查询变慢都会阻塞整页。按 REQ-013、AC-046、AC-080 保持现有业务口径不变，将工作台只读内容拆为可并行请求的模块接口，让页面先展示已完成的模块并允许模块级重试。

本次不改变任务分组、权限范围、排序、数量上限、详情入口和“全部未完成任务”分页接口；保留原聚合接口兼容已有调用方。

## 行为与验收

- 页面进入工作台后并行请求概况、需求、缺陷和最近动态；概况返回前只展示概况加载态，其他模块完成后按模块显示。
- 概况、需求、缺陷或最近动态单独失败时，其他已成功模块仍可查看，失败模块显示原有错误反馈和独立重试入口。
- 刷新工作台同时刷新四个模块；切换组织沿用租户作用域 key，旧组织响应不能写入新页面。
- 每个新接口仍实时校验当前用户的租户成员资格和项目访问范围；返回字段与原工作台聚合响应对应模块一致。

## 契约与数据影响

新增只读接口：

- `GET /api/tenants/{tenantId}/workbench/overview`：日期、时区、未完成总数和四类任务摘要。
- `GET /api/tenants/{tenantId}/workbench/requirements`：本人有效需求总数和最多 5 条摘要。
- `GET /api/tenants/{tenantId}/workbench/defects`：四类本人缺陷摘要，每类最多 5 条。
- `GET /api/tenants/{tenantId}/workbench/recent`：时区和最近 10 条动态。

四个接口复用原租户/项目授权、状态排除、数据库查询预算和响应外壳；不新增表、迁移或写权限。服务端 OpenAPI 与 Web 生成类型同步更新。

## 最小任务

- 后端：增加四个 Controller 路由、响应 schema 和对应查询 Service 方法，保留原聚合路由。
- 前端：增加四个 feature API/query，工作台按模块消费并展示独立加载/错误态，保留全部任务和详情查询。
- 验证：补充 HTTP 边界、工作台组件及真实 Fastify/MySQL 场景；执行两端类型、Lint、格式、构建和契约检查。

## 验证结果

- `server`: `node_modules/.bin/tsc --noEmit`、受影响模块 ESLint、`nest build` 与 OpenAPI 导出通过；专用测试库运行 `vitest run --config vitest.config.integration.ts test/workbench-search.integration-spec.ts`，5/5 通过。
- `web`: 生成类型后工作台定向 Vitest 2 文件/13 项、`tsc --noEmit`、受影响 feature ESLint 通过；四个独立 HTTP 路径均有边界测试。
- 未执行认证浏览器网络瀑布对比、生产容量/p95 和部署；当前证据证明接口并行与模块级反馈，不将其等同于生产 SLA 提升。

## 最近动态二次拆分（2026-11-01）

在保留 `GET /workbench/recent` 兼容的前提下，新增：

- `GET /workbench/recent/tasks`：最近任务，服务端分支内直接按更新时间取前 10 条。
- `GET /workbench/recent/requirements`：最近需求，服务端分支内直接按更新时间取前 10 条。

Web 端并行请求两个分支，按 `updatedAt`、`id` 重新合并并截取前 10 条，页面仍保持原“最近动态”统一列表；其中一个分支失败时，已成功分支仍可显示并保留独立重试。旧 `/workbench/recent` 聚合接口不删除。

本次没有新增表或迁移。验证补充为工作台前端 2 文件/15 项、真实 Fastify/MySQL 工作台场景 5 项、两端受影响模块类型检查/Lint/格式检查及 OpenAPI 快照检查通过。生产 p95、浏览器 Network waterfall 和容量收益仍需在认证环境单独测量。
