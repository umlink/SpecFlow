# zero-to-design 状态

status: in-progress

## 设计端
- 目录名：web
- 中文别名：桌面研发协作平台

## 当前阶段
阶段 5：已有系统核心页面集合 v1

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
not-applicable

## 当前打磨项
首版实现与运行核对

## 候选决策
- 四页集合：沿用既有中性色方向，待整组反馈
- 已拒绝候选：无

## 设计系统来源
- 权威来源：docs/prototype/web/design/DESIGN.draft.md
- 原始来源：.project-flow/design.md；web/src/styles/globals.css
- 来源状态：partially validated
- 已有系统盘点：complete

## 已锁定决策
- 方向：信息优先的中性色研发工作台
- 主色：#171717
- 字体：Geist Variable + 中文系统字体回退
- 数据：纯UI演示，不调用业务API

## 设计约束
- 来源：zero-to-design 内部能力
- 已使用：typeset、layout、adapt、clarify、interaction-state、prototype-platform
- 用户明确指定的额外 skill：无

## 待决问题
- 页面集合首版反馈；不阻塞本轮制作

## 工艺检查记录
- 待运行核对

## 文件清单
- [x] existing-system.md
- [x] component-inventory.md
- [x] DESIGN.draft.md
- [x] 05-screen-map-v1.md
