# 现有系统盘点

- 范围：AIFlow 桌面 Web；2026-10-28。
- 产品来源：`.project-flow/spec.md` r11、`design.md` r5、`state-review.md`、`ai-prompts.md`。
- 已观察：`web/src/app/router.tsx` 只有首页/404；`styles/globals.css` 已有 shadcn neutral 变量、Geist；`components/ui/button.tsx` 是 base-nova 按钮。
- 技术：React 19、TS strict、Vite 8、Tailwind 4、React Router 7、Base UI、lucide-react。
- 扩展：开发模式独立 `/design-preview/:screen?`，保留原首页。原型源码沿用 `web/src/features/design-preview/`，不另建技术栈或重复依赖树；本目录保存设计依据与截图。
- 组件缺口：当前仅 Button 可复用；原型局部补导航、状态标签、原生 Dialog、网格与状态反馈。不升级为业务公共组件。
- 适配基线：1440×900、1280×720、1024×768；低于1280折叠侧栏；看板内部横向滚动。
- 无障碍基线：语义按钮/链接、标签、可见焦点、原生 dialog 焦点约束与 Esc、文字状态与图标并存。
- 运行核对：四页已在应用内浏览器验证；各视口和关键键盘路径见 ui-verification.json。源码核对与真实业务验证仍分别记录。

## 已知差异

工程初始化与部分规范阶段描述不同，以实际 package.json 和源码判断工具状态；设计行为仍以有效规格为准。本轮不重写原有全局主题，不修改服务端权限或状态规则。
