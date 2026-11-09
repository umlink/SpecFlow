# 任务列表按需求筛选（含未关联需求）

用户 2026-11-08 确认：任务列表页新增需求筛选控件；选中需求后去掉「关联需求」横幅，由下拉回显；固定项包含「未关联需求」。

## 目标与边界

- 任务列表、看板、Excel 导出共用同一需求筛选条件；交互与迭代筛选一致（远程搜索、加载更多、固定项）。关联 REQ-004 / AC-011、AC-103、AC-104，沿用既有编号，不新增 REQ/AC。
- 保留需求详情 `?requirementId=<uuid>` 深链、新建任务按当前需求预填、已取消需求隐藏新建入口等既有行为。
- 不覆盖：权限与状态规则（B-01、B-05、B-09、B-10 不变）、数据库迁移、需求与迭代联动、其他列表页筛选、真实 MySQL 页面联调。

## 行为与验收

- 正常路径：展开「按需求筛选」→ 按编号或名称搜索 → 选中具体需求或「未关联需求」→ URL 写入 `?requirement=<uuid>` 或 `?requirement=unlinked`；`listTasks` 收到 `requirementId` 或 `unlinked=true`；列表、看板、Excel 导出条件一致；切换视图保留筛选；清空下拉或「重置」移除参数并恢复全部。
- 关键失败路径：非法 `requirement` 值 → 「需求筛选参数无效」空态；具体需求详情 403/404/5xx → 「所选需求不可用」+ 重试；候选搜索失败 → 下拉内错误提示与重试；`unlinked` 与 `requirementId` 同时出现 → 服务端 400（Conflicting filters），前端不生成该组合。
- 无状态流转变化；已取消需求仍可作为筛选项，以便筛出其历史任务（filter 模式不禁用候选）。

## 契约与数据影响

- `GET /api/tenants/{tenantId}/projects/{projectId}/tasks` 与 `GET .../exports/tasks.xlsx` 新增可选查询参数 `unlinked`（`true`/`false`，默认 false），与 `requirementId` 互斥；命中条件为 `requirement_id IS NULL`。
- 同批交付的契约链：`server/src/modules/tasks/dto/tasks.dto.ts`、`server/src/modules/exports/dto/exports.dto.ts` → `tasks.service.ts`、`exports.service.ts` 的 where → `server/openapi.json` → `web/openapi.json` → `web/src/lib/api/schema.d.ts`。
- 列表游标 binding 加入 `unlinked`，避免不同筛选条件复用游标；`TaskFilters`、列表缓存 `matches`、看板 key、导出 filters、详情返回 URL 白名单同步。
- 前端 URL：控件使用 `requirement`（空 / UUID / `unlinked`），`requirementId` 仅作为需求详情深链别名继续读取；二者不并存。无数据迁移、无权限模型变化。

## 最小任务

1. 后端：`taskQuery` 增 `unlinked` 与冲突校验；列表与导出 where 增 `requirementId: null` 分支；导出 DTO 保留冲突校验。
2. 契约：导出 OpenAPI 快照 → 同步 web 快照 → 生成前端类型；不手写生成文件。
3. 前端：`RequirementSearchSelect` 增 `mode='filter' | 'assign'`（assign 为默认，新建弹窗行为不变），固定项「全部需求 / 未关联需求」、queryKey 按 mode 隔离；任务页插入控件、去掉横幅，同步 URL 解析、重置、导出、缓存与白名单。
4. 文档：本说明、`web/docs/ui-design.md` 筛选顺序与固定项、`spec.md` AC-011 措辞。
5. 验证：前后端 lint / typecheck / format:check / build、web test、api:check，以及 1440 / 1280 / 1024 三档视口核对。

## 交付清单（共享文档与契约产物）

- 新增本说明 `.project-flow/changes/task-requirement-filter.md`。
- 共享规格：`.project-flow/spec.md` AC-011（沿用原编号）、`web/docs/ui-design.md` 筛选顺序与固定项。
- 契约产物：`server/openapi.json` → `web/openapi.json`（两份快照哈希一致）→ `web/src/lib/api/schema.d.ts`（由 `api:generate` 生成，未手写）。
- 实现文件：`server/src/modules/tasks/dto/tasks.dto.ts`、`tasks.service.ts`、`server/src/modules/exports/dto/exports.dto.ts`、`exports.service.ts`；`web/src/features/requirements/requirement-search-select.tsx`、`web/src/features/tasks/task-list-page.tsx`、`api.ts`、`task-list-cache.ts`、`web/src/lib/detail-navigation.ts`；新增/扩充上述模块的测试。
- `.project-flow/design.md:70` 及工作区中其他既有未提交改动不属于本轮，未一并修改、提交、推送或部署。

## 规格冲突（待用户确认，未擅自改规格）

- `.project-flow/design.md:70` 写「需求下拉只展示同迭代需求」，与 `RequirementSearchSelect` 现有实现（按名称/编号搜索当前项目需求）及本次「与迭代类似」的筛选交互冲突。本次按 `web/docs/ui-design.md` 的优先级执行全项目候选、不做迭代联动；该句是否修订需用户另行确认。

## 验证结果

验证命令统一使用 Node 22.23.4 与 `NODE_OPTIONS=""`：WorkBuddy Bash 默认注入的 fs-broker shim 会让 Vitest worker 超时、ESLint 出现 EPIPE / broker timeout，去掉后同一命令可稳定完成。

- 契约链：`server pnpm build` + `openapi:export` 重新生成 `server/openapi.json`，复制到 `web/openapi.json`（两份 SHA-256 一致：`b183bcd2…421f`），`web pnpm api:generate` 重生成 `schema.d.ts`，`web pnpm api:check` 与 `server pnpm openapi:check` 均通过；生成类型中任务列表与任务导出都出现 `unlinked?: "true" | "false"`。
- 服务端：`pnpm typecheck`、`pnpm lint`、`pnpm build` 全通过；`pnpm test` 23 文件 / 93 项全通过（含新增 `tasks.dto.spec.ts` 的 2 项冲突校验）。改动源码与单测的 scoped ESLint / Prettier 通过。
- 前端：`pnpm typecheck`、`pnpm lint`、`pnpm build` 全通过（仅既存大 chunk 警告）；`pnpm api:check` 通过；改动文件 scoped ESLint / Prettier 通过。受影响单测 5 文件 / 36 项全通过：未关联需求筛选、深链回显、重置、非法参数、assign 模式回归、导出条件、缓存 matches、详情返回白名单。
- 前端全量 `pnpm test`：71 文件 / 433 项，432 通过、1 失败。唯一失败为 `workbench-page.test.tsx > changes page size through the table…`（找不到「每页 30 项」menuitemradio）；已在 `e9a9d6b` 的干净临时工作树上单独复现，属既存失败、与本轮改动无关，未按通过记录。此前带 shim 的一次全量运行还出现 `iteration-list-page.test.tsx` 5s 超时，去掉 shim 后该项通过，属环境抖动。
- 浏览器：Chrome + Mock API，1440 / 1280 / 1024 三档各 1 项，共 3/3 通过：筛选控件可见、下拉含「全部需求」「未关联需求」、选中后 URL 写入 `requirement=unlinked`，且 `body.scrollWidth` 等于视口宽度（无横向溢出）。临时探针 spec 已删除，未纳入交付。
- 格式：`web pnpm format:check` 因既存 `src/styles/globals.css` 失败，`server pnpm format:check` 因既存 5 份迁移指南 md 与 `test/developer-native-hosts.integration-spec.ts` 共 6 文件失败；这些文件本轮均未修改，改动文件单独 Prettier 检查通过。
- 未执行/未覆盖：真实 API / MySQL 页面联调（后端只跑了 DTO 单测，浏览器只用 Mock API）、全量 `test:e2e`、生产容量与部署验收。`web/docs/development.md` 的三档视口检查已用定向 E2E 覆盖，不等于完整视觉回归。
- `.project-flow/spec.md` 的 Prettier 告警在 `e9a9d6b` HEAD 版本同样存在，属既存；本轮只改 AC-011 一行，未做整篇格式化。
- 当前仍为未提交、未推送、未部署的工作区改动；工作区中另有他人/先前轮次的未提交改动，本轮未一并处理。

## 2026-11-09 评审修复：失效筛选恢复

沿用 AC-011 的清除筛选行为：需求参数非法或所选需求读取失败时提供「清除需求筛选」，无需手动编辑 URL；同时清除 `requirement` 与旧 `requirementId`，保留状态、视图等其他条件。读取失败时仍停止受该需求约束的任务查询，保留原重试入口，不以缓存内容绕过权限错误。无接口、权限或状态变化。

回归覆盖非法参数恢复、需求 404、旧深链 403 及清除后保留状态筛选；先复现失败后修复。与派生刷新、资料排序回归联合执行，三个文件 28 项通过，Web typecheck、改动源码 ESLint 通过。未运行全量测试、生产构建、浏览器或真实接口联调；本地服务保持停用，未提交或推送。
