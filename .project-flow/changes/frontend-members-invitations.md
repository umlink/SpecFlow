# FE-11 组织成员、邀请链接与注册/加入流程

## 目标与边界

在组织设置中加入「成员」「邀请」两个页签，并补齐邀请链接真正可用的两端：注册页与邀请接受页。关联 REQ-001 / AC-001、AC-029；REQ-011 / AC-003、AC-039、AC-041、AC-076、AC-078、AC-100。

不含：Owner 转让（见「已知遗留」，客户端缺读模型）、组织停用/启用的平台侧操作（属平台管理）、成员的个人资料编辑。

## 行为与验收

- 设置页改为三个页签：基本信息与阈值 / 成员 / 邀请，页签写入 URL `?tab=`，刷新保持。
- 成员（Owner/Admin 可管理）：
  - 列表显示姓名、邮箱、用户名、角色、状态（正常/已停用/已移除），分页 20 条。
  - 角色下拉仅对非 Owner、非本人的正常行开放，只在 `admin` 与 `member` 之间切换（服务端角色契约本就不含 Owner）。
  - Owner 行不提供任何操作，并说明「组织负责人需先通过 Owner 转让变更」。
  - 停用/移除先弹二次确认；服务端返回 `ASSIGNMENT_HANDOVER_REQUIRED` 时就地改为「该成员在项目中仍有未完成任务或需求」，确认后携带 `confirmUnassign: true` 重试（只解绑分配，不改状态、不删记录）。
  - `LEADER_TRANSFER_REQUIRED` 提示先到项目设置交接负责人；`OWNER_TRANSFER_REQUIRED` 提示需先转让 Owner。
  - 已停用成员提供「恢复」；恢复只恢复组织成员资格，不自动恢复项目权限（文案已说明）。
- 邀请：
  - 生成时填写被邀请邮箱，成功后展示一次性链接（`invitationUrl`）与到期时间，支持复制；链接绑定邮箱且只能领取一次，文案提示线下发送。
  - 列表显示邮箱、类型（成员/负责人邀请）、状态（待接受/已使用/已撤销/已过期）、到期时间；待接受可撤销，其余可「重新生成」得到新链接。
  - 邮箱格式非法时前端直接拦截，不发请求；邮箱已是成员（1105）给出对应提示。
- 注册页 `/register`：邮箱、用户名、显示名称、密码（≥8）；注册成功后自动登录并跳转 `next` 或组织列表；已登录用户访问时直接跳转。支持 `?next=`（只接受站内绝对路径，防开放重定向）。
- 邀请接受页 `/invitations/accept`：
  - 令牌优先从 URL hash 读取（`#token=`，不进 Referer/日志），兼容 `?token=`。
  - 校验结果区分 available / used / revoked / expired / tenant_unavailable，非 available 不给领取入口。
  - 未登录：说明「须用被邀请邮箱登录或注册」，提供带 `next` 的登录/注册链接。
  - 已登录：显示将以哪个账号加入，领取成功后刷新会话并进入组织列表；邮箱不匹配（403）给出明确提示。
- 登录页新增「注册」入口并支持 `?next=` 回跳。

## 契约与数据影响

无契约变更。复用 `GET /tenants/:id/members`、`POST /tenants/:id/members/:userId/{role,disable,restore,remove}`、`GET/POST /tenants/:id/invitations`、`POST /tenants/:id/invitations/:id/{revoke,regenerate}`、`POST /auth/register`、`POST /invitations/{inspect,accept}`。

前端新增 `features/settings/{settings-members-panel,settings-invitations-panel}`、`features/auth/invitation-api.ts`、`features/auth/pages/{register-page,invitation-accept-page}`；`projects/schemas.ts` 导出 `tenantMemberSchema` 供复用；`lib/paths.ts` 增加 `register`、`invitationAccept` 与 `safeInternalPath`；`lib/auth/session.ts` 导出 `csrfToken()`；路由新增两条公开路由；登录页接入 `next`。

## 验证结果

- `pnpm typecheck`、`eslint`（改动范围，`--max-warnings 0`）、`prettier --check`：通过。
- 单元测试：settings 13/13（新增成员 4 项、邀请 3 项）；回归 risks 5、reports 10、notifications 7、projects 10、tasks 12、iterations 15、requirements 10、workbench 10、`src/lib` 19 全部通过。
- `pnpm build`：通过，新增 `register-page` 3.77 kB、`invitation-accept-page` 4.86 kB chunk。
- 真实端到端（真实后端 + 远程 MySQL）：
  1. 管理员在「邀请」页生成 `qa-member@example.test` 的邀请，拿到一次性链接。
  2. 该邮箱注册后打开邀请链接，页面正确显示组织名与到期时间；点击「接受邀请并加入」后进入组织列表，显示自己为「成员」。
  3. 该成员侧栏**没有「设置」入口**，直接访问 `/settings` 显示「无权访问组织设置」——补上了上一轮遗留的成员权限验证缺口。
  4. 管理员在「成员」页看到 2 名成员，把该成员改为「管理员」后，该成员随即出现「设置」入口并可打开组织设置页。
  5. 「邀请」页显示该邀请状态为已使用，可重新生成。
  6. 验证后已把该成员角色改回「成员」，演示数据保留 2 名成员与 1 条已使用邀请。

## 已知遗留

- **Owner 转让未实现**：`POST /tenants/:id/owner-transfer` 要求 `tenants.version`，但客户端可用的读模型（`GET /me/tenants`、`GET /tenants/:id/settings`）都不返回该字段——settings 返回的是 `tenant_settings` 的版本，两者当前恰好相等但会各自独立增长。为避免用错版本号造成误判，页面不提供转让按钮；需要后端补一个返回租户版本（或接受无条件转移）的接口后再做。
- 组织侧「通知默认值」对已存在的成员不追溯（服务端行为），页面文案已说明。
- 成员列表暂不支持按角色/状态筛选（接口支持，页面未做，等有更多成员时再加）。
