# 编码助手接入：SpecFlow REST Skill

当前仅提供 SpecFlow，使用宿主 HTTP 能力直接调用现有开发者 REST，无专用运行脚本、Node.js、MCP 或全局 CLI 依赖。`/api/mcp` 固定 HTTP 410；原 AI 测试执行与批次回写不在开放能力中。

## 安装完整文档包

下载 [SpecFlow 完整文档包](../public/skills/specflow.zip)，把包内 `specflow/` 文件夹放到宿主 Skills 目录：Codex 为 `~/.codex/skills/`，Claude Code 为 `~/.claude/skills/`。更新时替换旧目录；当前包不包含运行脚本。宿主中的私有凭据与未决请求应保存在 Skill 目录之外，升级时保留。

```text
specflow/
├── SKILL.md
└── references/
    ├── protocol.md
    ├── markdown.md
    └── api/
        ├── index.md
        └── 每个接口一份 Markdown
```

只下载 [SKILL.md](../public/skills/specflow/SKILL.md) 会缺少引用文件。重新加载 Skill 后可用 `$specflow` / `/specflow`（宿主支持时）或 `specFlow-*` 自然语言意图。按当前步骤读取接口文档，已读且未变化的说明可复用，不一次加载所有文件。

## HTTP 能力与登录

需要宿主原生 HTTP 工具，或可用的 curl/PowerShell，支持自定义请求头、JSON、multipart、真实状态与完整响应，以及工具侧安全凭据注入/存储。只会读取网页的工具不能完成全部操作。

1. 组织 Owner/Admin 开启“允许 SpecFlow 接入”，成员在接入页创建个人组织 PAT。
2. 用户在宿主安全凭据输入处或自己的私有终端配置 PAT，指定可信平台 origin；不发送到聊天、可见命令/日志、仓库或业务参数文件。
3. 按 [会话兑换](../public/skills/specflow/references/api/exchange-token.md) 使用 PAT 兑换开发者 accessToken。响应 Token 在工具侧保存，模型只接收脱敏身份及期限；普通业务请求使用开发者 accessToken。
4. 按 [本人上下文](../public/skills/specflow/references/api/get-context.md) 和 [项目列表](../public/skills/specflow/references/api/list-projects.md) 核对真实组织及项目，再核对本地仓库。

PAT 当前有效期30天，开发者 accessToken 默认最多15分钟且不超过 PAT 剩余期限，无 refreshToken；每次调用实时重验父 PAT、账号、组织开关、成员和项目资格。仅明确短期过期时重新兑换并重发一次，失权不循环登录。无安全凭据能力时由用户在其私有 HTTP 客户端操作，不能声称已登录。

`specFlow-logout` 清理当前平台的宿主本地凭据，不撤销远端 PAT，也不删除未决记录。立即失效请在网页撤销 PAT。教程中的旧 `{{token}}` 变量只显示安全输入说明，令牌列表仍可显式复制本人令牌。

## 流程与接口导航

| 意图                  | 行为                                                                      |
| --------------------- | ------------------------------------------------------------------------- |
| login / logout / init | 配置凭据、核对身份/组织/项目/仓库或清理本地凭据                           |
| plan / import         | 读取需求、验收、采用 PRD 和完整关联任务，分析覆盖；确认具体增量清单后导入 |
| author                | 对话形成需求、一份 PRD Markdown 和一个 HTML；确认后分步创建、上传、挂载   |
| apply                 | 执行选定本人任务或缺陷；任务先生成、保存并回读独立技术方案，再开始        |
| verify / finish       | 记录真实检查和未验证项；确认后完成本人任务或提交缺陷修复结果              |
| status                | 只读核对对象及未决结果，不自动重放                                        |

完整前缀为 `specFlow-`。主流程见 [Skill](../public/skills/specflow/SKILL.md)，字段与每个接口的前置/后续规则见 [接口索引](../public/skills/specflow/references/api/index.md)，正文与图表见 [Markdown/Mermaid 规范](../public/skills/specflow/references/markdown.md)。

## 确认、幂等与恢复

写入前保存原平台/身份标识、方法/路径、完整原始请求、稳定幂等键、来源版本及用户确认内容到宿主私有状态；不记录凭据，不写入目标仓库。确认具体内容后提交，成功响应与当前状态回读分开记录。已有具体授权不重复询问，用户已授权执行任务时方案保存不增加审批。

当前服务端没有独立 preview、approval、resume 或请求结果查询接口。旧脚本的命令及本地哈希不属于服务端协议，不能在新 Skill 中虚构对应接口。

- 只读请求可有界重试；分页中断、重复游标或来源变化不能视为完整读取。
- 有效七天窗口内，支持幂等的未知写入仅在原身份/完整参数/原键齐备且原授权适用时，最多一次原请求重发以取回幂等结果；持续未知则停止。过期或记录不全不自动重放。
- 409 按业务码分别处理版本、来源、状态与幂等冲突；不能只更新版本或更换键强行提交。
- 上传不支持业务幂等，未知结果不自动重传。创建需求、上传、挂载及多批导入是独立步骤，分别报告成功与未完成内容。
- 创建响应和幂等结果可能是原快照；按返回 ID 读取当前状态。详情相符或列表查不到都不是原请求成功/未执行的充分证明。

完整处理规则见 [通用协议](../public/skills/specflow/references/protocol.md)。完成任务不完成需求/迭代；缺陷仅报告已修复并等待网页人工复测关闭。未经当轮授权不提交/推送代码、部署或补记工时。

## 既有教程与维护

本次不修改服务端或历史迁移。数据库中旧 MCP/脚本教程在成员页显示停用提示，保留原文供平台管理员更新；前端不再生成旧脚本下载地址。服务端仍接受历史教程变量，客户端仅作兼容停用显示，不把它解释为开放能力。

Skill 的21个接口文件依据当前 Controller/Zod 与 [OpenAPI](../../server/openapi.json) 核对，每份记录 operationId 和契约指纹。接口变化后维护对应文档，重新核对字段/示例/恢复规则及链接，再重新打包 `specflow.zip`。压缩包只包含 `specflow/SKILL.md`、`specflow/references/**/*.md`，不包含脚本、凭据或本地记录；校验包内文件与源码逐字节一致。

以上是源码与交付说明；真实身份、宿主凭据工具、上传和线上部署需在实际环境单独验收。
