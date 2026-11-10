# 编码助手接入：SpecFlow REST Skill

当前仅提供 **SpecFlow**。`aiflow-development` 和 `aiflow-planning` 已从项目分发目录删除，`/api/mcp` 服务已禁用并返回 **HTTP 410 / MCP_DISABLED**。组织开启接入或持有有效 PAT 均不能恢复 MCP；现有客户端中的 AIFlow MCP 配置应停用或移除。

## 安装

需要 Node.js 22.22.3+。将以下两个文件按原目录结构一起安装；只下载 SKILL.md 不包含调用能力。

- [SKILL.md](../public/skills/specflow/SKILL.md) → `specflow/SKILL.md`
- [aiflow.mjs](../public/skills/specflow/scripts/aiflow.mjs) → `specflow/scripts/aiflow.mjs`

Codex 用户目录为 `~/.codex/skills/specflow/`，Claude Code 为 `~/.claude/skills/specflow/`。网页“SpecFlow Skill 接入教程”按当前平台地址提供下载链接、macOS/Linux 和 Windows PowerShell 安装示例。无需 MCP 配置、额外 npm 依赖或全局 CLI。

## 登录与权限

在自己可控的交互终端运行，平台地址替换为实际 HTTPS origin（本机开发允许 HTTP）：

```sh
node ~/.codex/skills/specflow/scripts/aiflow.mjs login --url https://your-platform.example
node ~/.codex/skills/specflow/scripts/aiflow.mjs whoami
node ~/.codex/skills/specflow/scripts/aiflow.mjs projects --all
```

按提示隐藏输入个人组织 PAT，不发送到聊天、命令参数或仓库。Claude Code 替换路径中的 `.codex` 为 `.claude`；Windows 使用用户目录的实际绝对路径。

PAT 由组织限定、30 天到期；组织“允许 SpecFlow 接入”、账号/成员资格和项目访问权仍实时校验。PAT 兑换开发者专用短期 accessToken，无 refreshToken，脚本只对明确短期过期重新兑换一次。凭据保存在用户私有 `~/.config/aiflow-specflow`，不写项目目录；退出本机登录不撤销远端 PAT，需要立即失效时在网页撤销。

## 流程

重新加载 Skill 后，可用 `$specflow` / `/specflow`（宿主支持时）或直接说明 `specFlow-*` 意图：

| 指令                  | 行为                                                                               |
| --------------------- | ---------------------------------------------------------------------------------- |
| login / logout / init | 登录、清理本机凭据、核对组织/项目与仓库规范                                        |
| plan / import         | 读取已有需求、验收、采用 PRD 和全量任务，分析覆盖；具体清单确认后导入              |
| author                | 对话整理需求并生成单份 PRD、单个 HTML；具体清单确认后创建并上传                    |
| apply                 | 处理选定本人任务或缺陷；任务先结合代码生成独立 Markdown 技术方案，保存回读后再执行 |
| verify / finish       | 记录实际检查与未验证项，展示交付后经确认完成任务或提交缺陷已修复                   |
| status                | 只读核对任务、缺陷和未决结果，不自动重放写入                                       |

以上指令完整前缀均为 `specFlow-`。技术方案每个任务各有一份，需求页只汇总查看；没有独立摘要等业务字段。正文、验收、需求关联或 PRD 变化后须更新方案。本地代码变化由宿主核对，平台不自动读取仓库。

原 MCP 独有的 AI 测试执行/批次回写当前停用，SpecFlow 暂无对应执行入口；测试用例“复制给 AI”和新增测试授权入口已禁用，网页人工测试保留。

任务回写仅当前负责人可执行，归档项目只读；完成任务不完成需求/迭代。缺陷只能由编码助手标记“已修复”，AI 检查是客户端自报，关闭仍由网页人工操作。没有用户当轮授权时不自动提交、推送、部署或补记工时。

## 写入与恢复

所有业务请求由 Skill 包内脚本调用受控 `/api/developer/*` REST。写入先预览，保存稳定幂等键、操作参数与审批哈希；导入和完成需用户对具体内容确认。用户已授权执行任务时，技术方案生成/保存属于执行前步骤，不增加审批流程。

网络结果未知时先核对平台记录和原请求日志，再用原身份、原参数、原键恢复；不换新键重复创建。409 保留草稿并重读来源，不只刷新版本强行覆盖。详情和命令参数以 [Skill](../public/skills/specflow/SKILL.md) 为准。

## 教程与历史记录

接入页不再提供 MCP 连接或旧 Skill 安装命令。三个内置客户端教程通过新增迁移更新为 SpecFlow；自定义旧 MCP 教程在用户页显示停用提示，平台管理员仍可编辑原文。模板支持 `platformUrl`、`skillDownloadUrl`、`skillScriptDownloadUrl`、`tenantId`、`token`；旧 `mcpUrl` 仅渲染停用说明。

历史迁移、审查和交付记录中的 MCP 工具数量/连接示例仅代表当时状态，不代表当前可用服务。历史协议的测试容器可显式启用内部兼容实现，发布应用固定关闭且没有环境变量开关。当前变更及实际验证见[实施记录](../../.project-flow/changes/specflow-only-access.md)。
