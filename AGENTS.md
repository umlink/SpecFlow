# AIFlow 工作区编码约定

适用根目录及 `web/`、`server/` 两个应用；进入应用目录同时遵循其 AGENTS.md。当前实查由根 Git 仓库管理，独立仓库拆分尚未执行。用户本轮明确指令优先；发现指令或规格冲突先指出具体位置，不自行扩大范围。

## 按任务读取

- 开发前先读 [简单 SDD 与跨仓约定](.project-flow/development.md)，只读取本次涉及的规则。
- 修改前端时读 [web/AGENTS.md](web/AGENTS.md) 与其链接规范；修改后端时读 [server/AGENTS.md](server/AGENTS.md) 与其链接规范。
- 涉及业务行为时读 [当前规格](.project-flow/spec.md) 对应 REQ/AC；涉及状态或权限时必须读其中 B-01、B-05、B-09、B-10 及 [状态场景](.project-flow/state-review.md) 的相关条目。
- 涉及 UI 时读 [设计规范](.project-flow/design.md) 对应页面；涉及模型/模板时读 [AI 规则](.project-flow/ai-prompts.md)；涉及文件时读 [七牛接入](.project-flow/qiniu-integration.md)。
- 初始化或调整依赖时读 [技术基线](.project-flow/tech-selection.md)。SDK 文档按已选主版本核对，不因官网首页更新自动升级技术栈。

## 工作流程

1. 先检查实际 Git 归属、工作区状态、现有实现和真实 package scripts，保留用户未提交修改。交付时同时列出根目录共享文档变更；不自动拆分仓库。
2. 按 SDD 将本次目标对应到已有 REQ/AC；新功能、接口/权限/状态变化用一份小变更说明，单点修复复用已有规格。需求清楚且已获授权时直接执行；只为真正影响行为的未决问题询问。
3. 按一个可验收用例实现最小纵向切片，复用现有模块、组件、请求和策略。新增目录按实际需要建立，不预生成全部模块。
4. 在所属子仓运行与改动相符的检查；记录实际结果及未运行原因，再更新变更说明。业务规则、状态、契约和实现有差异时一并修正，历史规格保留。
5. 交付说明改了什么、验证了什么、尚有什么实际限制。文档核对、Mock、桩服务、真实联调分别表述，不将尚未执行的检查标为通过。

## 共同边界

- TypeScript strict；外部数据以 unknown 接收并校验，正常路径不用 any、非空断言或双重断言掩盖错误。只在有依据的边界作局部例外并写原因。
- 业务状态、授权与统计以服务端为准；浏览器 URL/菜单隐藏、JWT 中的旧角色不是实时业务授权。平台、组织、项目作用域分别处理。
- 先验证身份、成员资格、项目访问和归档条件，再按固定状态表操作；原子提交、版本冲突和幂等按已有规范实现。
- 密钥只在服务端配置；日志、前端构建变量、示例及提交不含真实凭据。生成文件由生成命令更新；迁移保留历史。
- 默认使用简单函数、业务模块和清楚的类型。没有当前用例时不加通用工作流、微服务、抽象基类、通用仓储或自动 AI 执行。
- 格式交给仓库 Prettier/EditorConfig，质量交给实际 ESLint/类型检查；修复问题本身，规则例外须局部且说明依据。

## 当前阶段

已建立前后端工程、Prisma 6/MySQL及35表；认证、组织/项目、工作项/迭代、工时、通知、AI与报告、查询/导出等后端模块已按用例实现并进行分模块真实数据库自测，实际范围和总回归见[后端计划](.project-flow/backend-plan.md)及各changes记录。前端登录、组织选择、工作台及项目列表/项目概览/项目设置/需求列表与需求详情/任务列表与任务详情/迭代列表与迭代详情已实现，真实联调与范围见[登录与工作台记录](.project-flow/changes/frontend-login-workbench.md)、[项目域记录](.project-flow/changes/frontend-projects.md)、[项目设置记录](.project-flow/changes/frontend-project-settings.md)、[需求域记录](.project-flow/changes/frontend-requirements.md)、[任务域记录](.project-flow/changes/frontend-tasks.md)、[迭代域记录](.project-flow/changes/frontend-iterations.md)，工时录入、个人周视图与项目汇总已实现，范围与延期验证见[工时记录](.project-flow/changes/frontend-timesheets.md)，项目风险页（规则风险）已实现，范围见[风险页记录](.project-flow/changes/frontend-risks.md)，站内通知中心与个人通知偏好已实现，范围见[通知记录](.project-flow/changes/frontend-notifications.md)，项目周报页（生成入口、历史与详情）已实现，范围与未联调项见[周报记录](.project-flow/changes/frontend-reports.md)，组织设置（基本信息、风险阈值、工时参数、通知默认值）已实现，范围见[组织设置记录](.project-flow/changes/frontend-tenant-settings.md)，组织成员与邀请、注册与邀请接受流程已实现，范围与未实现项见[成员与邀请记录](.project-flow/changes/frontend-members-invitations.md)，审计日志与 CSV 导出已实现，范围见[审计与导出记录](.project-flow/changes/frontend-audit-exports.md)，全局搜索（命令面板与结果页）已实现，范围见[搜索记录](.project-flow/changes/frontend-search.md)，组织级 AI 设置（总览/提供商/能力/用量）与需求拆解、风险建议入口已实现，范围与未联调项见[AI 设置记录](.project-flow/changes/frontend-ai-settings.md)与[AI 入口记录](.project-flow/changes/frontend-ai-entry-points.md)；账号自助改密与密码重置落地页已实现，范围见[账号记录](.project-flow/changes/frontend-account.md)；平台管理（组织生命周期、负责人邀请、账号恢复、平台审计）已实现，范围与环境变化见[平台管理记录](.project-flow/changes/frontend-platform.md)；组织负责人转让已实现（后端读模型补 `tenants.version`），见[负责人转让记录](.project-flow/changes/owner-transfer.md)；AI 拆解草稿支持逐条编辑，见[草稿编辑记录](.project-flow/changes/breakdown-editable.md)；附件面板支持复制内嵌图片引用，见[附件引用记录](.project-flow/changes/attachment-inline-reference.md)；内嵌图片可见渲染与附件缩略图/PDF 预览已实现（V11-14 主体），见[附件媒体记录](.project-flow/changes/attachment-media-preview.md)；Docker/MySQL8.4多副本、真实云联调、恢复演练与容量验收分别核对，不能从接口存在或构建通过推导产品全部验收通过。生成契约由Controller/Zod导出，不手改生成物。本文件不授权部署或推送。
