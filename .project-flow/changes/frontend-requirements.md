# 前端需求列表与需求详情

## 目标与边界

关联 REQ-003、REQ-012、REQ-015，AC-006、AC-007、AC-008、AC-066、AC-104、AC-042。实现项目工作区的"需求"页签：需求列表（筛选、未规划/按迭代、虚拟滚动）与需求详情（标题与 Markdown 描述编辑、状态操作、迭代移动、评论、附件）。

不覆盖：AI 拆解面板（REQ-005，后续切片）；@ 提及的选择 UI 与解析（评论先以 `mentions: []` 发布，输入 `@` 不产生提醒）；评论编辑（仅发布与删除）；关联任务表与需求内嵌图片上传 UI（详情描述中的内嵌图片渲染为占位）；迭代管理页签；真实后端浏览器联调与共享开发库写入。

## 行为与验收

- 列表页路由 `/organizations/:tenantId/projects/:projectId/requirements`；筛选（状态、优先级、迭代含"未规划"、负责人、业务编码精确查询）全部表达在 URL；数据用 `GET requirements` 的 cursor 分页 + TanStack Virtual 3 虚拟滚动，滚动近底部自动取下一页，显示服务端 total 与已加载数。
- 列表行显示编码、标题、状态、优先级、负责人、所属迭代（迭代名来自 `GET iterations`，未规划单独显示）与更新时间；行点击进入详情；空态/403/其他错误分别呈现，错误保留请求编号与重试。
- 新建需求弹窗：标题（1–200）、优先级、负责人（项目成员候选）、所属迭代（仅开放迭代）、Markdown 描述；创建携带一次性 Idempotency-Key，成功后失效列表并进入详情。
- 详情页头部显示编码、状态、优先级、曾入快照徽标；操作按 B-05 展示层收敛：
  - 草案/已确认/实现中：状态 Select 在三个执行态间推进或回退；"标记完成"先直接请求，服务端返回 `409 CONFIRMATION_REQUIRED` 时弹出确认（说明任务不会被自动完成），确认后带 `confirmCompletion` 重发；"取消需求"二次确认（任务不自动取消）。
  - 已完成：可取消或重开为草案/已确认/实现中；已取消：仅重开为草案。
  - 删除需求：`hasCloseSnapshot=true` 禁用并说明改用取消；确认文案说明任务解除关联但不删除。
- 属性卡：优先级与负责人变更即时 PATCH（乐观锁 version）；所属迭代变更是显式动作，调 `move-iteration`（未完成任务同事务跟随的说明随控件展示）；进入实现中但未排期时显示"待重新排期"；终态需求禁用迭代移动。
- 描述：编辑模式（标题 + Markdown textarea）与预览切换；显式保存携带 version，`409 VERSION_CONFLICT` 提示刷新。渲染统一走 react-markdown 10 + remark-gfm 4 + rehype-sanitize 6，脚本与原始 HTML 被转义；受保护的内嵌图片渲染为占位，不泄漏直链。
- 状态时间线：`GET requirements/{id}/history` 最近 20 条。
- 评论：`GET/POST comments`（documentType=requirement），支持 Markdown，发布按钮在空文本时禁用（服务端 EMPTY_COMMENT 兜底）；新在前，cursor 加载更早；删除仅展示给作者本人，服务端对管理者同样放行（403 时说明）。
- 附件：上传（multipart `file`，20MB）成功后以完整 mountIds 集合 PATCH 需求激活；列表区分普通挂载与描述内嵌引用；下载走鉴权接口生成 Blob（不暴露签名直链）；删除附件被引用时提示先移除引用；对象存储未配置时明确提示。
- 查询键：`['tenant',t,'project',p,'requirements'|'requirement',id,...]`；写操作统一失效需求详情与列表前缀；状态类命令每次点击使用新幂等键（现态检查天然幂等），创建类（需求、评论）沿用"网络不明保留键"策略。

## 契约与数据影响

- 未修改后端接口、迁移或生成类型；新增依赖 `react-markdown@10`、`remark-gfm@4`、`rehype-sanitize@6`、`@tanstack/react-virtual@3`（技术基线指定版本）。
- `move-iteration` 无 preview/confirm 参数（未完成任务自动跟随），前端以文案说明影响；`member-candidates` 实为项目成员候选（@mention/负责人下拉数据源），添加项目成员的候选改用 Owner/Admin 限定 `GET T/members` 目录并按 403 降级提示——修正了项目设置切片中把 candidates 当"可添加候选"的误用（见 frontend-project-settings.md 的补充）。
- Markdown 编辑器按技术基线为 MDXEditor 3；registry 已到 `@mdxeditor/editor` 4.x（peer 支持 React 19），主版本与基线不符需另行核对后再迁移，本轮采用基线允许的兜底方案（textarea + 预览），内嵌图片上传 UI 随编辑器迁移一并补齐。
- E2E 夹具补充需求域路由并改为有状态（transition/PATCH/评论发布后的 refetch 返回最新数据），与统一响应外壳保持一致。

## 最小任务

1. 导航/路由：启用"需求"页签，列表与 `requirements/:requirementId` 详情路由。
2. feature：契约 schema（对齐生成类型）、API（幂等写、204 处理、multipart 上传、Blob 下载）、查询键与统一失效。
3. 页面：虚拟滚动列表与筛选、创建弹窗、详情（描述编辑、属性卡、时间线、评论、附件）。
4. 测试：API 边界 5 项、列表交互 3 项、详情交互 4 项；E2E 夹具有状态化并新增 4 个场景。
5. 更新本记录与前端约定中的已实现范围。

## 验证结果

- `pnpm typecheck`、`pnpm lint`、`pnpm build` 通过；`pnpm test` 43/43（新增 12 项）。
- 浏览器 E2E 14/14 通过（系统 Chrome 渠道，按用户要求本功能域完成后统一执行一次）：原有 10 项保持通过，新增列表/详情渲染与时间线、完成确认流（409→confirm→状态变更）、评论发布、1280×720 两页面无横向溢出。
- 期间修正：`move-iteration` operationId 实为 `move_iterationRequirement`（带下划线）；详情页 Select 收起态显示原始值（confirmed/UUID）而非标签，为全部 Select 的 SelectValue 显式提供当前值中文标签并复查截图确认。
- 局部规则例外：`react-hooks/incompatible-library`（TanStack Virtual 与 RHF watch 为既定选型 API，值不外传）、需求 API 测试文件的 `no-unsafe-assignment`（vi.fn 无法精确类型化 openapi-fetch 泛型签名），均已注明依据。
- 未做真实后端浏览器联调：登录凭据不在仓库，且需求写操作会影响共享开发库；接口形状以生成类型与 Zod 边界校验为准。附件上传/下载链路仅有 Mock E2E，未在真实七牛配置下验证。
