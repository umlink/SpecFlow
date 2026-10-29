# FE-18 组织负责人（Owner）转让

## 目标与边界

补齐 REQ-001「Owner 唯一且可转让」在前端的落点。关联 AC-001、AC-030、AC-093。

不含：多人同时转让的排队/审批、转让后自动交接项目负责人（服务端未定义该语义，项目负责人归属保持不变）。

## 前置缺口与修复

Owner 转让接口要求提交 `tenants.version` 做乐观锁，但前端此前拿不到该版本：

- `/api/me/tenants` 的 `tenantSummary` 只返回 id/name/status/role/membershipStatus；
- 组织设置接口返回的是 `tenant_settings.version`，与 `tenants.version` 是两套独立自增的计数；
- 平台接口虽返回 `tenants.version`，但仅平台管理员可访问。

因此前端若"猜一个版本号"提交，冲突时会把正确的操作判成失败，误判风险不可接受。本次先在**服务端读模型补字段**，再接前端：

- `tenantSummarySchema` 增加 `version`（非负整数），登录响应与 `/api/me/tenants` 一并返回；
- `AuthService.tenants()` 从 `tenants.version` 取值；
- 重新导出 `server/openapi.json` 并同步到 `web/openapi.json`，再生成 `web/src/lib/api/schema.d.ts`；
- 服务端集成测试 `test/workspace.integration-spec.ts` 的期望对象同步该字段（新建组织默认 `0`）。

## 行为与验收

- 成员页签中，**仅当前登录账号在本次组织里是 owner** 时，对「状态正常、非本人、非 owner」的成员显示「设为负责人」。
- 点击后弹出确认框，明确「对方成为负责人、你变为管理员、负责人唯一、只能由新负责人再转回、项目负责人归属不受影响」。
- 提交 `POST /api/tenants/:tenantId/owner-transfer`，携带 `{ targetUserId, version }`；成功后失效成员查询并调用会话刷新，使当前账号的角色与版本立即更新（否则页面仍按 owner 显示管理动作）。
- 版本冲突（1007）时提示组织已被他人修改并刷新会话，避免继续用旧版本重试。

## 契约与数据影响

**契约变更**：`tenantSummary` 新增 `version` 字段（向后兼容，仅新增字段）。涉及 `server/src/modules/identity/dto/auth.dto.ts`、`auth.service.ts`、`server/openapi.json`、`web/openapi.json`、`web/src/lib/api/schema.d.ts`。

前端改动：`web/src/lib/auth/schemas.ts`（会话组织加 `version`）、`features/settings/api.ts`（`transferTenantOwner`）、`features/settings/settings-members-panel.tsx`（入口、确认框、mutation）、对应测试夹具。

## 验证结果

- 服务端：`pnpm typecheck`、`eslint src/modules/identity` 通过；集成测试 `test/workspace.integration-spec.ts` **11/11** 通过（含 `/api/me/tenants` 返回结构的严格断言）。
- 前端：`pnpm typecheck`、`eslint`（`--max-warnings 0`）、`prettier --check` 通过。
- 单元测试：settings **15/15**（新增 2 条：owner 可转让且携带 `version`、admin 看不到入口）；回归 platform 6、account 6、risks 5、reports 10、notifications 7、projects 10、tasks 12、iterations 15、requirements 10、workbench 10、timesheets 11、audit 3、exports 3、search 5、ai 2、`src/lib` 19。
- `pnpm build`：通过。
- 真实联调（真实后端 + 远程 MySQL）：
  1. 把 `qa-owner@example.test` 邀请进演示组织并接受，成员页出现 2 个「设为负责人」入口；
  2. 演示负责人转让给「QA 负责人」后，列表立即显示本人为「管理员」（带停用/移除）、对方为「负责人（Owner）」（无操作），转让入口消失；
  3. QA 负责人登录后用同样入口转回，演示负责人恢复 Owner，QA 负责人变为管理员；
  4. 全程无控制台错误，会话刷新生效（当前账号角色即时更新）。

## 演示数据变化

- 演示组织新增成员 `qa-owner@example.test`（现为 admin），并消耗一条成员邀请。

## 已知遗留

- 转让后服务端不校验项目负责人归属，可能出现"组织负责人与项目负责人不是同一人"，产品上允许，界面已提示。
- 没有"撤回转让"能力：如需恢复，只能由新的负责人再次转让。
