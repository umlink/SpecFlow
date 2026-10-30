# AIFlow 关键页面 UI 预览

四页首版已完成，用户已确认保持当前方向。沿用 React 19、TypeScript、Vite 8、shadcn/ui base-nova 与 Tailwind CSS 4；设计基线来自 [既有界面规范](../../../.project-flow/design.md)。

## 打开预览

2026-10-30 新增：[项目概览 UI 候选 v3](http://127.0.0.1:5173/design-preview/project-overview)。按最新要求，每个内容模块独占一整行、纵向展开。默认用 15 位成员、240 个任务评审，也可切换单人、45 人与空项目。保留四项统计、任务状态、成员负载、本周与累计工时、六类规则风险及其明细、完整最近更新。正式业务页面未替换，等待用户评审。

v1 因未充分考虑动态任务与成员数量被拒绝，[历史候选](http://127.0.0.1:5173/design-preview/project-overview-v1)与截图保留，不作为正式设计依据。

v2 的两列方案已按反馈迭代为 v3，[v2 历史候选](http://127.0.0.1:5173/design-preview/project-overview-v2)仅供版本回溯。

v2/v3 采用一致的多成员静态示例；单人成套数据参考截图，截图未覆盖内容用示例补齐。详见[打磨记录](design/06-polish-log.md)和[v2 浏览器验证](design/06-project-overview-v2-verification.json)。

在工作区根目录执行 `pnpm --dir web dev`，打开以下地址。预览路由只在开发模式注册，生产构建不包含演示页面与数据。

| 页面     | 可交互预览                                                   | 核心内容                                                 |
| -------- | ------------------------------------------------------------ | -------------------------------------------------------- |
| 工作台   | [打开工作台](http://127.0.0.1:5173/design-preview/workbench) | 个人待办、今日关注、项目进度、本周投入                   |
| 项目任务 | [打开任务看板](http://127.0.0.1:5173/design-preview/tasks)   | 四列看板、列表、筛选、新建演示任务、可全屏详情           |
| 我的工时 | [打开工时周视图](http://127.0.0.1:5173/design-preview/time)  | 每日明细、工时录入、日期/步长/日上限错误反馈             |
| AI 设置  | [打开 AI 设置](http://127.0.0.1:5173/design-preview/ai)      | 三能力独立配置、提示词编辑、虚拟预览、恢复默认与草稿保护 |

所有内容均为本地演示数据；新增任务、工时与配置仅在当前预览内存中保留，刷新后还原。没有业务 API、真实持久化、认证授权、七牛或模型联调。AI 设置展示独立的组织管理员示例，不代表实际成员授权。

底部“界面状态”可查看加载、空、错误与无权画面。Ctrl/Cmd + K 打开任务搜索；任务详情 Esc 先退出全屏，再关闭。窄桌面看板与工时网格在容器内部横向滚动。

## 页面截图

以下为固定演示数据的 1440px 桌面截图；其他视口截图保存在 `design/`。

### 工作台

![工作台](design/workbench-1440.png)

### 任务看板

![任务看板](design/tasks-1440.png)

### 工时周视图

![我的工时](design/time-1440.png)

### AI 设置

![AI 设置](design/ai-1440.png)

## 实现与验证

- [页面地图](design/05-screen-map-v1.md)、[实现契约与状态矩阵](design/05-pages-implementation-v1.md)、[设计基线草案](design/DESIGN.draft.md)。
- 实际源码位于 [前端原型 feature](../../../web/src/features/design-preview/preview-shell.tsx)，设计文档与截图保存在本目录。
- 实际通过：前端 lint、TypeScript/生产构建、现有 Vitest 2 项测试；40 项浏览器交互/状态核对，4页 × 3档桌面布局核对。
- [浏览器记录](design/ui-verification.json)保留24项交互、16项页面状态与12组视口结果；[变更与限制](../../../.project-flow/changes/key-page-ui-preview.md)记录工程检查。
- 本轮没有运行完整 Playwright E2E 套件，不将本地原型校验算作业务 AC 或数据库、云服务验收。

首版方向已确认；最终设计规范与进一步的像素细节打磨可在后续设计迭代中完成。
