# 编码助手只读接入

本切片提供组织级个人令牌及五个只读 MCP 工具。任务状态回写和开发 Skill 尚未交付；不能把接入成功视为任务已完成。

## 开启与创建令牌

1. 目标环境先应用已提交迁移：在 `server/` 执行 `pnpm db:migrate:deploy`。生产迁移按部署流程执行。本轮仅自动应用了专用测试库，未修改共享开发库或生产库。
2. 组织 Owner/Admin 在组织设置开启“允许编码助手接入”，保存设置。
3. 当前组织成员打开左下角账号菜单 → 编码助手接入，输入设备名称并创建组织令牌。明文仅显示一次，存入本机个人环境变量 `AIFLOW_TOKEN`，不写入仓库或模型消息。
4. 同一令牌可用于本组织内多个有权项目；不能访问未加入项目、其他组织或他人个人 AI 分析会话。改密/恢复、撤销/过期或关闭组织接入都会使后续调用失败；普通网页退出只结束浏览器会话，组织令牌仍可单独撤销。

## Codex App / CLI

将以下条目加入客户端 MCP 配置（将域名替换为应用的同源 HTTPS 地址），并确保启动客户端的进程能读取 `AIFLOW_TOKEN`：

```toml
[mcp_servers.aiflow]
url = "https://aiflow.example.com/api/mcp"
bearer_token_env_var = "AIFLOW_TOKEN"
```

`bearer_token_env_var` 指定环境变量名，不是令牌值。参考[官方 MCP 配置](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)。本轮未自动修改用户的 Codex 配置或建立真实宿主连接。

## Claude Code

在个人配置中使用 HTTP MCP，并通过环境变量展开 Authorization，避免将真实令牌写入仓库：

```json
{
  "mcpServers": {
    "aiflow": {
      "type": "http",
      "url": "https://aiflow.example.com/api/mcp",
      "headers": { "Authorization": "Bearer ${AIFLOW_TOKEN}" }
    }
  }
}
```

环境变量需在启动 Claude Code 前设置。配置规则见[官方 MCP 说明](https://code.claude.com/docs/en/mcp)。本轮未执行真实 Claude Code 连接验收。

## 仓库绑定与读取

仓库 `.aiflow.json` 仅保存非秘密配置，projectId 使用网页目标项目的 UUID，不能填写任务/需求的显示编码：

```json
{
  "serverUrl": "https://aiflow.example.com/api/mcp",
  "tenantId": "目标组织 UUID",
  "projectId": "当前项目 UUID",
  "tokenEnv": "AIFLOW_TOKEN"
}
```

这份文件不自动配置 MCP，也不授予权限。客户端读取后先调用 `get_project_context({"projectId":"当前项目 UUID"})`，核对返回的组织/项目与仓库绑定一致，再调用：

- `list_my_tasks`：只返回令牌本人的任务，默认推荐执行中/阻塞及需求明确或无需求的待办；按任务当前迭代分组，游标绑定当前用户、组织、项目与筛选。
- `list_requirements`：按需求自身当前迭代筛选，支持现有状态/负责人/编码等参数和游标；本切片不新增关键词全文检索参数。
- `get_requirement_context`：默认返回简述、PRD 目录与未读标记、关联任务分页和迭代信息。读取 PRD 时显式提供 `requirementId`、`resourceId`、`contentRevision`，逐份按需读取；变更/删除/类型不符明确失败。HTML 交互稿仅元数据。
- `get_task_context`：完整任务、关联需求/资料目录及各自迭代上下文；不开放任务修改。

所有工具必须传 projectId，每次重验组织令牌及项目资格。输出含 `dataAsOf`；摘要和正文不混称，超出 1 MiB 响应预算明确报错。分页未结束或附件未读时，不能声称已了解全部资料。

MCP 主体内容是 JSON-RPC 工具结果，不套 REST 成功外壳。当前无跨请求会话，GET/DELETE 返回405，初始化/通知/工具调用使用POST。原生客户端无需Origin头；提供Origin时必须匹配服务端APP_ORIGIN，生产从同源应用入口接入。服务端复用现有 Nest/Fastify、权限和业务读取服务，不调用模型API。
