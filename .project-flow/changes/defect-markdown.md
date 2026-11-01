# 缺陷内容 Markdown 化

## 目标与边界

缺陷创建表单的描述、期望结果、实际结果、复现步骤和环境信息统一使用 Markdown，复用现有安全编辑器，便于粘贴或上传截图、表格和代码。关联缺陷创建与详情展示；不新增缺陷状态、权限或独立附件系统。

## 行为与验收

- 新建缺陷的五个内容字段显示 Markdown 编辑器，并支持现有内部图片上传/粘贴引用。
- 缺陷详情、来源观察、处理说明和修复说明按统一安全 Markdown 管线渲染，空字段仍显示空态。
- 创建或编辑缺陷时，服务端从全部内容字段收集内部附件引用，在缺陷文档范围内原子同步；无效、跨项目或非图片内嵌引用沿既有附件规则拒绝。

## 契约与数据影响

- `POST/PATCH /api/tenants/{tenantId}/projects/{projectId}/defects` 增加与需求/任务一致的 `attachments.mountIds` 字段；已有 `*Md` 字段和响应形状保持不变。
- 无数据库迁移；同步使用现有 `attachment_references` 与缺陷文档类型。

## 最小任务

- Web：缺陷创建使用 `MarkdownEditor`，详情使用 `MarkdownPreview`。
- Server：补齐缺陷创建/编辑的附件引用同步、缺陷存活引用判断和生成契约。
- 验证：两端类型、Lint、格式、构建、单测与 OpenAPI/API 检查；真实 MySQL/对象存储和认证浏览器上传另行记录。

## 验证结果

- `server/node_modules/.bin/vitest run src/modules/defects/defects.service.spec.ts`：1 个文件、1 项通过。
- `server/node_modules/.bin/tsc --noEmit`、`server/node_modules/.bin/eslint . --max-warnings 0`、`server/node_modules/.bin/nest build`：通过。
- `web` 类型检查、lint、Prettier、Vite 构建及全量 Vitest：54 个文件、287 项通过；`server/dist/openapi-export.js --check` 通过，服务端与 Web OpenAPI 快照保持一致。
- Server 全量 Prettier 检查仅报告既有未改动文件 `server/test/defects.integration-spec.ts`；缺陷真实 MySQL 集成因当前 shell 未提供 `TEST_DATABASE_URL` 未执行。真实对象存储上传、认证浏览器和生产容量验收仍未执行。
