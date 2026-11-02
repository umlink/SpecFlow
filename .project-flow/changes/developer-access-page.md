# 编码助手接入独立页面

## 目标与边界

按用户要求，将现有“编码助手接入”弹窗迁为组织作用域独立页面，关联 V11-16-AC-01/09/10/12。保留个人组织令牌、客户端配置、统一 Skill 下载与仓库绑定说明；本轮不增加说明编辑或数据库存储能力。

## 行为与验收

- 左下角账号菜单跳转到独立页面，沿用现有登录和组织资格守卫；正常组织成员可管理自己的令牌。
- 页面分为个人组织令牌、客户端配置与 Skill、仓库绑定三个区域，复用现有组件与主题；支持直接访问、刷新及浏览器前进后退。
- 创建后的明文令牌仅保留在当前页面内存，支持主动隐藏；离开、刷新或切组织后不再展示，不进入 URL、Query 或 Mutation 缓存。旧令牌仍只能查看元信息和撤销。
- 未开启接入时禁用创建；列表失败时保留重试，不显示空列表或可创建状态。权限与写入校验仍由服务端执行。

## 契约与数据影响

新增前端路由 `/organizations/:tenantId/developer-access`，菜单与路由共用元信息。沿用现有 developer-tokens REST 接口；无后端、OpenAPI、依赖、数据库模型或迁移变更。接入说明和 Skill 的保存方式不变。

## 最小任务

1. 迁移页面并移除布局中的弹窗状态及挂载。
2. 注册组织路由、统一路径与账号菜单链接。
3. 更新既有令牌生命周期 E2E，验证三档尺寸、配置与下载、离页/刷新清除明文、令牌撤销。
4. 执行相关检查并同步设计、进度和交付入口。

## 验证结果

- 页面专项 Vitest 3/3 通过：离页返回保留元信息但清除明文、明文不进入查询/变更缓存、切组织重置明文和表单、无权读取时不提供创建入口。
- Web 全量 `lint` 通过；本次文件的 Prettier 检查通过。此前已确认全量格式检查包含既有文件及旧测试产物问题，本轮不扩大格式化范围。
- `typecheck`、`build` 未通过：工作区其他改动中的 `audit-panel.tsx` 重复声明 `location`，`risk-list-page.tsx` 与 `project-overview-dashboard.tsx` 重复导入等 TS 错误阻断。未修改这些其他任务的改动；本轮检查不是全量通过。
- 已更新并运行原有三档令牌生命周期 E2E（Chrome + Mock API），补齐当前契约的 `allowTestExecution` 字段与 POST 200；1440/1280px 用例在组织选择阶段被上述项目概览文件产生的 Vite 编译错误遮罩挡住，尚未进入新页面，随后中止本轮。1024px 及三档视觉验收未完成，不将旧弹窗截图当作本轮证据。测试输出在 `web/test-results/developer-access-page/`。
- 未运行后端、真实令牌写入、真实客户端/模型或生产验收。没有新增接口、依赖或迁移；未提交、推送或部署。

共享文档变更：本说明、`design.md`、`changes/delivery-status-sync.md`、`progress.json`；Web README 追加新路由。

## 2026-11-02 三端详细接入教程

### 目标与行为

按用户要求，在原客户端页签内加入 Codex App、Codex CLI、Claude Code CLI 七步教程：安装/登录与仓库选择 → 创建令牌及环境变量 → MCP 与 Skill → 仓库绑定 → 连接验证 → 首次只读验证及选任务开发 → 常见问题。沿用 V11-16-AC-01/09/10/12，不新增后端或数据库配置能力。

教程区分终端命令和对话提示词，提供 Windows PowerShell 与 Bash/Zsh 令牌输入、两种系统的 Skill 安装命令。Codex App 说明桌面进程环境与终端环境的区别；Codex CLI 提供可选 `mcp add --bearer-token-env-var` 命令；Claude 仍使用不含明文的 `.mcp.json` 环境变量引用。Skill 安装遇到同名文件保留现有文件；仓库绑定补充复制按钮与教程之间的锚点导航。

首次验证要求读取正确的组织、项目和本人任务，不把“服务已配置”当作“已连接”；开发与完成确认分开。排查覆盖 401、403、超时/404、localhost/WSL/远程地址、Skill/配置作用域、明文丢失及结果未知，不引导绕过现有授权。

### 来源核对

2026-11-02 实际读取官方文档，页面保留对应链接：

- [Codex MCP](https://developers.openai.com/codex/mcp/)、[Codex Skill](https://developers.openai.com/codex/skills/)、[Codex CLI](https://developers.openai.com/codex/cli/)、[App](https://developers.openai.com/codex/app/)。部分旧地址现重定向到 ChatGPT Learn，安装与界面以官方现行指引为准。
- [Claude 快速开始](https://code.claude.com/docs/en/quickstart)、[MCP](https://code.claude.com/docs/en/mcp)、[Skill](https://code.claude.com/docs/en/skills)。
- 本机只读执行 `codex --version` / `codex mcp add --help`，确认已安装 CLI 支持环境变量认证参数；没有执行安装、环境变量写入或真实 MCP 配置修改。

### 本轮验证

- `pnpm typecheck`、`pnpm build` 通过；生产构建保留既有大 chunk 提示。此前其他改动中的重复声明/导入已消除，本轮未修改相关文件来规避错误；上轮失败记录仍按原范围保留。
- 本次 4 个源码/测试文件的 ESLint 与 Prettier 检查通过。未重复执行已知包含既有文件及旧测试产物问题的全量格式检查。
- 接入页专项 Vitest 3/3 通过；Chrome + Mock API 令牌生命周期 E2E 3/3 通过，覆盖 1440/1280/1024×1000、三个客户端配置、两类系统安装命令、Skill 下载字节一致、无明文进入配置、离页返回/刷新及撤销。各轮测试数量不累加为全量回归。
- 已查看三档配置区域及 1440px 页面顶部截图，无横向溢出或文本遮挡；截图位于 `web/test-results/developer-client-guide/`。结果摘要见[验证记录](../evidence/developer-client-guide-validation.json)。
- 教程及生成命令已完成文档/页面验证；未在真实 Codex App、Codex CLI、Claude Code CLI 会话中执行接入命令、真实令牌写入、模型对话或任务回写。未修改本机凭据、客户端配置或环境变量；未提交、推送或部署。


后续状态：上述硬编码教程已由[公共教程配置](developer-guide-configuration.md)替代，三篇正文一次迁入数据库。历史浏览器记录保留原范围；当前配置维护、动态展示与通用复制以新变更及其证据为准。
