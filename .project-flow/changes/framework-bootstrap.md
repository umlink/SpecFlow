# 前后端最小框架初始化

## 目标与边界

按用户授权通过 nvm 切换至 Node 22 LTS，优先使用官方 CLI 建立 web/server 最小工程。关联全部 REQ 的工程前置条件，不实现业务 REQ/AC，不进入登录、租户、项目或 AI 功能开发。

本机实查 web/server 均受根 Git 仓库管理；本轮沿用现有布局，不自动拆仓。两个应用各自拥有 package.json 和 pnpm-lock.yaml，根目录不建立应用 package.json。

## 行为与验收

- web 可独立启动与生产构建，提供最小首页、路由/Query provider、Tailwind/shadcn 基础配置。
- server 使用 NestJS 11 + Fastify 5，提供 `/api/health/live` 进程存活探针，运行时输入/输出校验及 Problem Details 错误。
- server 从真实 Controller/Zod DTO 导出 OpenAPI；web 使用仓内快照生成客户端类型，完成真实 HTTP 调用验证。
- 无数据库就绪探针、业务认证或云服务接入；不返回虚假数据库/业务成功。

## 契约与数据影响

仅新增公开的进程存活探针及其错误契约，无业务数据、权限或迁移影响。正式业务接口仍须按现有规范实现实时授权。

## 最小任务

1. nvm 运行时及 CLI 模板生成，保留现有文档/格式配置。
2. 对齐严格 TS、ESLint、pnpm、测试与构建版本；Vite 8 使用明确支持它的 Vitest 版本。
3. 后端最小 HTTP/配置/日志/OpenAPI，前端最小入口和生成类型。
4. 执行真实质量、构建、HTTP/契约与浏览器检查，更新阶段说明。

## 验证结果

进行中；以本任务结束时实际命令和输出补全。当前不将尚未执行的检查标为通过。
