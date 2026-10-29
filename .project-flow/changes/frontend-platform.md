# FE-17 平台管理（组织生命周期、负责人邀请、账号恢复、平台审计）

## 目标与边界

补齐 REQ-011 与 REQ-001 中「账号恢复仅由平台管理员核验后操作」的前端落点。关联 AC-038、AC-040、AC-041、AC-075、AC-076、AC-077、AC-093。

不含：组织内的业务内容读取（契约本身不提供）、删除组织、跨租户报表、订阅计费、平台配置项维护。

## 行为与验收

- **入口与权限**：组织列表页头部对 `platformRole === 'platform_admin'` 显示「平台管理」；路由 `/platform` 由会话门保护，非平台管理员进入时显示「仅平台管理员可访问」并说明组织内管理应由 Owner/Admin 完成，不渲染任何治理页签。
- **组织页签**：
  - 列表显示名称与标识、状态（待领取/已启用/已停用）、负责人是否已领取、本月 token 用量；分页 `共 N 个组织 · 第 x / y 页`。
  - 创建组织填写名称、标识、负责人邮箱；成功后**立即展示负责人邀请链接**并提示有效期与「仅绑定邮箱本人可领取一次」，提供复制。
  - `pending` 组织提供「重签邀请」（需要重新填写负责人邮箱，因为契约不返回原邮箱），说明新链接会替换旧链接；`active`/`disabled` 提供停用/启用，请求携带当前 `version`。
  - 版本冲突时提示「该组织已被其他人修改，列表已刷新」，并主动失效列表查询。
- **账号恢复页签**：输入用户邮箱或用户名与核验说明（写入审计），签发一次性重置链接；说明该操作会退出该账号所有设备，且组织管理员无权代为操作。
- **平台审计页签**：按动作与时间筛选，游标分页 `共 N 条 · 已加载 M 条`，显示时间、动作与对象、结果、操作者；注明平台日志不包含组织内业务内容。

## 契约与数据影响

无契约变更。使用既有 `GET/POST /api/platform/tenants`、`POST /api/platform/tenants/{id}/{disable,enable,owner-invitations}`、`POST /api/platform/password-resets`、`GET /api/platform/audit-logs`。新增 `features/platform`（schemas / api / queries / 组织面板 / 恢复面板 / 审计面板 / 页面 / 测试）；`lib/paths.ts` 增加 `platform`；路由新增 `/platform`；组织列表页加入口与空态指引。

## 验证结果

- `pnpm typecheck`、`eslint`（改动范围，`--max-warnings 0`）、`prettier --check`：通过。
- 单元测试：platform 6/6（列表与用量、停用携带版本、创建后展示邀请链接、仅 pending 可重签、非平台账号被拒、三页签可见）。
- 回归：account 6、settings 13、risks 5、reports 10、notifications 7、projects 10、tasks 12、iterations 15、requirements 10、workbench 10、timesheets 11、audit 3、exports 3、search 5、ai 2、`src/lib` 19，全部通过。
- `pnpm build`：通过，`platform-page` chunk 25.06 kB（gzip 7.39 kB）。
- 真实联调（真实后端 + 远程 MySQL）：
  - 平台管理员登录后落在组织列表页并看到「平台管理」入口；治理页三个页签齐全。
  - 组织列表读到 2 个组织；创建「QA 验证组织」（`qa-verify-team`）后立即拿到负责人邀请链接。
  - 用该链接完成注册与领取：组织从「待领取」变为「已启用」，负责人显示已领取，领取人成为 Owner。
  - 停用该组织后，该组织负责人打开组织列表看到「已停用」且无法进入；重新启用后恢复可进入。演示组织未受影响。
  - 账号恢复签发链接成功；平台审计读到 96 条真实记录（含 `platform.admin.initialize`、`tenant.create`、`invitation.issue`、`account.password_reset.issue` 等）。
  - 普通成员（演示负责人）访问 `/platform` 显示「仅平台管理员可访问」，无治理内容泄漏。

## 环境与演示数据变化

- 新增平台管理员 `platform-admin@example.test`（通过 `scripts/platform-admin.mjs init`，密码由当时环境变量决定，未写入仓库）。
- 新增账号 `qa-owner@example.test`、组织「QA 验证组织」（`qa-verify-team`，状态 active），以及一条已使用的负责人邀请。

## 已知遗留

- 组织列表不支持按状态筛选（契约只接受 offset/limit）。
- 创建组织后若未及时保存邀请链接，只能通过「重签邀请」再生成一条（旧链接失效，符合服务端语义）。
- 没有删除组织的入口，产品范围未包含。
- 重置链接与邀请链接都需要线下传递，没有邮件发送能力。
