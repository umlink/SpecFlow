# V11-16 首个只读接入切片

## 目标与边界

2026-10-30 用户授权开始开发，并明确个人令牌为组织级。关联 V11-16-AC-01～04、09、10、12；沿用 B-01/B-05/B-09/B-10、[详细规则](developer-assistant-v1.1.md)。先实现组织开关、个人组织令牌管理和五个只读工具；任务回写/完成记录及开发 Skill 留在下一切片。

## 行为与验收

组织管理员独立开启接入；成员为当前组织创建30天个人令牌，明文只显示一次，只保存 SHA-256；可列出/撤销本人令牌。令牌不绑定浏览器刷新会话，改密/恢复通过凭据版本使其失效。令牌不能访问常规 JWT REST 接口。

每次 MCP 请求认证组织令牌，工具显式接收 projectId；实时重验用户/令牌/组织/成员/开关/项目成员。关闭开关、撤权、过期/撤销立即阻止后续调用。Owner/Admin不绕过项目资格。归档项目允许显式只读；本人默认开发列表排除。PRD仅按明确文件与内容版本读取。

## 契约与数据影响

- personal_access_tokens 新表：用户、组织、名称、随机令牌摘要/识别前缀、固定scope、签发凭据版本、期限、撤销/创建/最近使用时间，不含project_id。
- tenant_settings 增加 developer_access_enabled 默认false，沿现有设置版本/管理员权限更新。
- JWT REST：GET/POST `/api/tenants/:tenantId/developer-tokens`，DELETE `.../:id`；列表仅本人、分页有界，响应不回传摘要或明文。创建结果未知时从列表核对/撤销重建，服务端不保存可回放明文。
- MCP `/api/mcp` 使用官方 SDK 2.x 的无跨请求会话 Streamable HTTP；使用 Nest/Fastify 原始响应适配，不套 REST 外壳。接受无Origin原生客户端；有Origin必须等于APP_ORIGIN，Host按受信应用来源/本地监听校验。
- 五个工具：get_project_context、list_my_tasks、list_requirements、get_requirement_context、get_task_context；不注册状态写工具。数据返回 dataAsOf、资源版本、分页/未读提示；响应超预算明确失败。

## 最小任务

1. 固定MCP SDK版本并验证Nest/Fastify协议适配，新增迁移和个人令牌认证。
2. 复用AccessService与需求/任务/资料服务；仅本人任务推荐过滤需要额外受限查询，不复制业务状态机。
3. 组织设置开关、个人菜单令牌管理及客户端配置说明，更新OpenAPI/前端类型。
4. 专用MySQL/Fastify/官方SDK客户端验证成功与拒绝路径，前端关键交互与三档视口检查。

## 验证结果

- 首个只读切片代码已实现：组织设置开关、个人菜单组织令牌管理（30天、仅展示一次明文、列表/撤销）、五个MCP只读工具。两个写工具和统一开发Skill尚未实现。
- 后端 typecheck、lint、build/OpenAPI导出通过；当前完整单元54/54通过。新迁移仅应用专用krflow_test数据库，不访问/修改共享开发库或生产库。
- 真实MySQL/Fastify：新功能与安全回归一轮19/19通过（当轮新增9项+安全10项）；补充真实HTTP套接字初始化/工具调用后，最终新增专项10/10通过。覆盖同一组织令牌访问两个已加入项目、跨组织/非成员拒绝、JWT/PAT隔离、Origin/Host、无会话GET405、默认任务分页与草案提示、PRD来源版本/类型/删除、撤权/过期/改密版本/关闭组织接入、本人撤销边界。
- PRD内容读取使用真实应用/测试MySQL+FakeStorage，仅替换对象存储边界；不认定真实七牛联调。MCP真实TCP请求和Fastify inject均有执行，不等同Codex App/CLI/Claude Code宿主连接。
- 前端 typecheck、build、api:generate/api:check及变更范围ESLint通过；最终设置/账号/需求/任务关联单元48/48通过（含新接入开关保存）。全量前端一轮175通过、2失败，失败为原有project-overview-page百分号拆分展示与旧30%/0%文本断言不一致，本轮未改该页面；不能报告全量通过。
- Playwright Mock浏览器3/3通过：1440/1280/1024各验证个人菜单、组织令牌创建、非秘密配置、关闭后明文不可再读和撤销；已检查1024截图。此轮不是浏览器连接真实后端。
- 全局前端lint的原有project-overview-dashboard.tsx:61冗余region role错误仍保留，未扩展修改概览。
- 未验收三个真实客户端、真实七牛、多副本/生产容量及任务写入；未执行部署、提交或推送。目标环境使用前必须按部署流程应用新迁移，详见[使用说明](../../web/docs/developer-access.md)。

官方资料： [MCP Fastify适配](https://ts.sdk.modelcontextprotocol.io/v2/serving/fastify.html)、[无会话与扩展](https://ts.sdk.modelcontextprotocol.io/v2/serving/sessions-state-scaling.html)、[Codex配置](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)、[Claude Code MCP](https://code.claude.com/docs/en/mcp)。本切片不调用任何模型API，不需要新增模型凭据。

## 后续任务回写的实现边界

在现有WorkItemCommands事务内复用状态动作，提取可复用的事务内入口以串接本人负责人、任务/关联需求/选定PRD版本和当前令牌资格校验；完成评论、状态事件、通知、审计及幂等结果同事务。不能先调用独立状态HTTP再另发评论，也不在事务内下载云文件。两个写工具及确认流程必须另行真实持久化/竞态验收后开放。

## 后续回写切片入口

2026-10-30 用户授权继续，两个写工具及原子记录进入[回写切片](developer-assistant-writeback.md)。本文件以上保留首个只读切片的历史实现/验证范围，不据此认定统一Skill或三个宿主验收完成。
