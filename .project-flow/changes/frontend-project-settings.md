# 前端项目设置页签

## 目标与边界

关联 REQ-002，AC-004、AC-005、AC-032、AC-075、AC-078、AC-079、AC-093、AC-100。实现项目工作区的"设置"页签：基本信息编辑、成员管理（添加/移除/负责人交接）与归档/恢复。

不覆盖：组织级设置（成员邀请、AI 配置、风险阈值、工时参数、审计）；需求/任务等业务页签；移除成员时逐条改派（后端确认未分配语义，前端提供确认流）；真实后端浏览器联调与共享开发库写入。

## 行为与验收

- 数据源为 `GET P/management`（管理视图）：项目负责人或组织 Owner/Admin 可访问；普通成员看到"没有管理权限"空态并保留返回概览入口；其他错误保留请求编号与重试。
- 基本信息表单（RHF + Zod，与新建项目共享字段规则）：名称、描述、起止日期；显式保存携带乐观锁 `version`，`409 VERSION_CONFLICT` 提示"已被他人更新"并提供"加载最新内容"（从服务器取最新值重置表单，不覆盖本人输入提示）。归档项目基本信息只读并说明恢复入口；项目标识展示为不可改的业务编码前缀。
- 成员管理：`GET P/members` 搜索（q）与 offset 分页；角色徽标区分负责人/成员，负责人行不提供移除/交接操作。"添加成员"对话框按需加载 `GET P/member-candidates`，选中后以 Idempotency-Key 调 `POST P/members`；`409 ALREADY_MEMBER` 提示已在项目中。未加入项目的 Owner/Admin 加载候选 404 时说明需先加入项目。
- 移除成员两步确认：`DELETE P/members/{userId}` 首次被 `409 STATE_CONFLICT` 拒绝时，对话框切换为"该成员还有未完成的需求或任务"，确认后带 `confirmUnassign=true` 重试；负责人需先交接（负责人行禁用移除，服务端仍为最终校验）。
- 负责人交接：`POST P/leader-transfer` 携带目标成员与当前 `version`；成功后失效项目作用域缓存，列表与项目头部负责人同步刷新；版本冲突提示刷新。
- 归档/恢复：`POST P/archive`、`POST P/restore` 二次确认 + Idempotency-Key；成功后失效项目与列表缓存，页头切换归档/活动状态；版本冲突提供刷新。归档不删除数据，文案说明业务内容只读、可随时恢复。
- 幂等键生命周期与新建项目一致：网络结果不明保留同一键，收到任何服务端响应后更换。
- 查询键：管理 `['tenant',t,'project',p,'management']`（staleTime 0，保证乐观锁版本新鲜）；成员/候选带完整项目作用域；写操作统一失效 `['tenant',t,'project',p]` 与项目列表前缀。

## 契约与数据影响

- 未修改后端接口、迁移或生成类型；使用既有 `GET P/management`、`PATCH P`、`POST P/archive|restore|members|leader-transfer`、`GET P/members|member-candidates`、`DELETE P/members/{userId}`。
- `removeProjectMember` 按 204 无响应体处理，跳过响应外壳解析；`updateProject`（PATCH 无幂等键）使用 `expectApi`，写失败不重试。
- 归档期间前端禁用基本信息编辑（后端允许，属展示层约束，规格口径"归档冻结业务编辑、例外仅成员/交接"）。
- schemas 增加 `memberSchema`/`memberListSchema`（对齐生成类型）与 `projectSettingsFormSchema`；与 `projectFormSchema` 共享字段与日期顺序校验。

## 最小任务

1. 导航/路由：设置页签启用，`/organizations/:tenantId/projects/:projectId/settings`。
2. feature：契约 schema、API（含幂等写与 204 处理）、查询键与统一失效。
3. 页面：基本信息卡、成员卡（添加/移除/交接对话框）、归档/恢复卡与 403 无权态。
4. 单元测试：保存版本、版本冲突重载、移除两步确认、403 无权。
5. 更新本记录与前端约定中的已实现范围。

## 验证结果

- `pnpm typecheck`、`pnpm lint`、`pnpm test`（31/31，新增设置页 4 项）通过；浏览器 E2E 按用户要求随下一功能域统一执行一次。
- 期间修正：交接对话框缺少乐观锁 version 参数（初版遗漏会导致 409）；`updateProject` 误将 Promise 直接传入 `expectApi`；渲染期读取 ref 触发 react-hooks/refs 规则，改用 state。
- 一次测试假警报源于夹具错误（leader 行未覆盖 displayName，列表出现两行"陈汐"），属测试数据问题而非组件缺陷；已修正夹具。
- 未做真实后端浏览器联调：登录凭据不在仓库且成员/归档写操作会影响共享开发库；接口形状以生成类型与 Zod 边界校验为准。
