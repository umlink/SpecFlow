# 核心页面集合 v1

| 页面     | 预览入口                    | 重点与需求                                    |
| -------- | --------------------------- | --------------------------------------------- |
| 工作台   | `/design-preview/workbench` | 待办、临期与项目概况；REQ-013、008            |
| 项目任务 | `/design-preview/tasks`     | 四列看板/列表、筛选、可全屏详情；REQ-004、014 |
| 我的工时 | `/design-preview/time`      | 周网格、逐条记录、校验；REQ-017               |
| AI 设置  | `/design-preview/ai`        | 三能力、模板编辑与恢复；REQ-009               |

主路径：工作台任务 → 任务详情 → 工时页记录；侧栏随时切换；AI 设置独立展示组织管理员上下文。

每页源码使用 `web/src/features/design-preview/pages/05-*-v1.tsx`，共用 `preview-shell.tsx` 和 `preview.css`。设计文档与截图留在用户指定目录，不复制应用构建与依赖配置。
