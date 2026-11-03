# SpecFlow 内置脚本 Skill 首个纵向切片

## 目标与边界

用户授权在 Web public 编写、测试并提交推送不依赖 MCP 的 Skill。沿 [已确认方案](specflow-skill-rest.md)、REQ-003/004/005/012、V11-16、B-01/05/09/10，实现包内脚本和使其可用的必要开发者 REST 入口；不增加 llms.txt、全局 CLI、依赖、表或迁移，不修改现有 MCP 和网页鉴权。

## 行为与验收

提供九个 specFlow-* 流程指令；确定性脚本负责隐藏 PAT 登录、短期 Token 兑换、限定请求、分页和原键原参恢复。分析/开发/验证由宿主遵循目标仓库规范进行；导入/完成必须展示具体内容后获得用户授权。平台写入复用已有批量创建和本人回写服务。

## 契约与数据影响

开发者接口单独位于 /api/developer，PAT 仅用于 POST /token，开发者 JWT 以独立 audience/purpose 认证，不进入普通网页入口。默认十五分钟且不超过父 PAT 期限，无 refreshToken；每次请求及业务提交实时验证父 PAT 和当前资格。上下文读取采用显式 POST 查询端点以直接复用现有严格 JSON schema，全部 no-store；响应仍遵循普通 REST 外壳、预算和真实 HTTP 错误。Controller/Zod 导出并同步 Web 契约。

## 最小任务

1. 兑换服务、独立 Guard 和必要读取/任务写入 Controller，复用现有业务规则。
2. public/skills/specflow/SKILL.md 及无依赖 Node.js 脚本，私有凭据与稳定 JSON 输出。
3. 真实 Fastify/专用 MySQL、脚本 HTTP 桩及构建产物验证，同步接入、规格和进度。

## 验证结果

- `node --test scripts/specflow-client.test.mjs`：13项HTTP桩/独立进程测试通过。覆盖私有凭据、精确确认参数、一次过期重试、拒绝路径、原键恢复/七天限制、父PAT身份、全分页/重复与来源变化、重定向、非交互拒绝、同键并发恢复日志保护。该脚本使用Node内置测试器，单独运行，不计入Web Vitest结果。
- `python3 scripts/specflow-login-pty.py`：macOS PTY/HTTP桩2项通过，真实终端隐藏输入及Ctrl-C取消，合成PAT未回显；未使用真实用户凭据或修改客户端配置。验证时将raw模式和监听设置在提示文字之前，避免过早粘贴的回显窗口；PTY夹具保留slave描述符直至读取结束，以适配macOS关闭时的缓冲行为。
- `corepack pnpm exec vitest run --config vitest.config.integration.ts test/developer-rest.integration-spec.ts test/developer-planning.integration-spec.ts test/developer-access.integration-spec.ts test/developer-task-writeback.integration-spec.ts`：真实Fastify/专用 `krflow_test`，4文件49项通过，含REST专项5项及既有批量回滚/并发/MCP/本人回写回归。REST专项另行5项通过；不把独立轮次相加。首轮REST夹具默认解包成功外壳，改用rawJson核对真实传输外壳后复测通过。
- Server `corepack pnpm test`：20文件79项通过；两端类型检查、受影响JS/TS的ESLint、受影响文件Prettier通过；Server构建/OpenAPI检查、Web API检查和生产构建通过，仍有既有大chunk提示。
- Skill `quick_validate.py`通过；构建的SKILL.md和scripts/aiflow.mjs逐字节与源文件一致。共享文档链接、进度JSON及 `git diff --check`通过。

新增12个REST操作，Controller/Zod→Server OpenAPI→Web快照/生成类型同批更新；未手改生成文件。共享文档变更包含本说明、原方案、spec、api-contracts、delivery-status-sync和progress.json；接入说明及Server README同步。无依赖声明/锁文件/迁移变更。根README既有用户修改保留。

本轮按用户授权提交并推送，未部署、重启已运行服务或安装用户Skill。真实Codex/Claude等宿主的自动选用、九指令对话与人类确认、生产HTTPS、其他系统终端及容量仍未验收；脚本和服务端自测不替代这些验收。现有MCP及两个Skill保持原行为。
