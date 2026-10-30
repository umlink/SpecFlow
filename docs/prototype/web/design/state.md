# zero-to-design 状态

status: in-progress

## 设计端

- 目录名：web
- 中文别名：桌面研发协作平台

## 当前阶段

阶段 6：工作台、工时和项目概览的业务页视觉统一已提交 bd0c90e；本轮对齐设计记录，最终微调未追加视觉验收。我的工时方向已获用户认可。

## 关键页面

- 工作台
- 项目任务看板

## 平台

Web · 设备形态：desktop

## 原型技术与预览

- React 19 + TypeScript + Vite 8
- shadcn/ui base-nova + Tailwind CSS 4
- 入口：`http://127.0.0.1:5173/design-preview/workbench`，命令 `pnpm --dir web dev`
- 源码位于实际前端应用 `web/src/features/design-preview/`，避免另建技术栈。

## 入口模式

existing-system

## 阶段 5 模式

core-set

## 阶段 6 模式

单屏增量：工作台/工时摘要一致性与项目概览六区域（2026-10-30）；历史候选保留

## 当前打磨项

业务页已采用轻量摘要、13px/600 正文色名称和小号单位；概览六区域含独立“整个任务累计”，以留白/细线分隔，表格保留局部边框。源码已核对；最后微调按用户要求不追加测试或浏览器验收。当前状态见 ../../../../.project-flow/changes/delivery-status-sync.md，历史设计记录保留。

## 候选决策

- 四页集合：沿用既有中性色方向；用户明确选择“保持当前方向”
- 已拒绝候选：项目概览 v1（未考虑动态规模）、v2 的两列结构（用户要求全部单行显示）。
- 项目概览 v2：历史多人规模候选，以 15/45 成员与可变任务量评审；已由 v3 单列方向取代。
- 项目概览 v3：用户已授权应用单列方向；正式页面后续又按反馈调整为横向状态条和无外框分区。v1/v2/v3 归档不作为当前外观或未批准的阻塞项。

## 设计系统来源

- 权威来源：docs/prototype/web/design/DESIGN.draft.md
- 原始来源：.project-flow/design.md；web/src/styles/globals.css
- 来源状态：历史原型与初版布局有范围内验证；最终业务页微调未追加运行验收。
- 已有系统盘点：complete

## 已锁定决策

- 方向：信息优先的中性色研发工作台
- 主色：#171717
- 字体：Geist Variable + 中文系统字体回退
- 数据：历史 design-preview 为纯 UI 演示；本轮我的工时迭代真实业务页，沿用现有 API，测试 Mock 与真实只读截图分别标注。

## 设计约束

- 来源：zero-to-design 内部能力
- 已使用：typeset、layout、adapt、clarify、interaction-state、prototype-platform
- 用户明确指定的额外 skill：无

## 待决问题

- 后续可选择细节打磨或最终规范整理，不阻塞本轮四页交付
- 我的工时 v1 已获用户明确认可（“很喜欢”）；路径 `/organizations/:tenantId/my-time`。按后续要求侧栏名称改为“工时”，设置入口移入左下角账号菜单；不重开整套视觉评审。
- 项目概览 v1/v2/v3 历史设计与归档入口继续保留，未在本轮重开评审。

## 工艺检查记录

- 四页1440/1280/1024视口通过；图标栏、内部滚动、字阶与弹窗已观察。
- 修正辅助字号、连续URL筛选与错误态保留草稿；详见05-pages-implementation-v1.md。
- 24项本地交互、16项状态核对；详见ui-verification.json。
- 项目概览 v2：四种规模场景、三档桌面、45 人三页、统一对比尺度、状态/重试已观察；详见06-project-overview-v2-verification.json。

## 文件清单

- [x] existing-system.md
- [x] component-inventory.md
- [x] DESIGN.draft.md
- [x] 05-screen-map-v1.md
- [x] 05-pages-implementation-v1.md
- [x] ui-verification.json
- [x] docs/prototype/web/README.md
- [x] 06-polish-log.md
- [x] 06-project-overview-verification.json
- [x] 06-project-overview-v1-1440.png
- [x] 06-project-overview-v1-1280.png
- [x] 06-project-overview-v1-1024.png
- [x] 06-project-overview-v2-verification.json
- [x] 06-my-time-redesign-v1.md
- [x] 06-workbench-redesign-v1.md
