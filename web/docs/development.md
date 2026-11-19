# 前端开发规范（精简版）

适用 React 19 + TypeScript + Vite 8、React Router 7 Data Mode、shadcn/ui/Tailwind、TanStack Query、RHF/Zod、openapi-fetch。这是本项目的工程约定；阿里与官方资料是依据，不意味着引入 Umi/Ant Design Pro 或改现有选型。以下目录是初始化目标，实际按需建立。

## 1. 入口与目录

入口链：`index.html → src/main.tsx → app/app.tsx`。main 只导入全局样式并挂载 React root/StrictMode；app 组合 providers 与 RouterProvider；providers 只初始化一次 QueryClient 等全局设施。路由、请求及业务初始化不堆进 main。

```text
src/
  main.tsx
  app/
    app.tsx
    providers.tsx
    router.tsx                 # 唯一路由装配与菜单元信息
    layouts/                   # 全局账号、组织、项目、平台布局/守卫
  features/
    tasks/
      pages/task-list-page.tsx
      components/task-form.tsx
      api.ts                   # 调用统一 client，不再封装 HTTP
      queries.ts               # keys、queryOptions、mutation hooks
      schemas.ts               # 表单/UI 校验；不复制服务端业务规则
      index.ts                 # 确有跨 feature 使用时才建立公共出口
  components/
    ui/                        # shadcn 基础组件
    common/                    # EmptyState、ErrorState 等通用 UI
    business/                  # 真正跨 feature 的业务展示组件
  hooks/                       # 不依赖具体 feature 的公共 hook
  lib/
    api/client.ts              # openapi-fetch、认证/错误/取消处理
    api/schema.d.ts            # 从 OpenAPI 生成，禁止手工修改
    paths.ts                   # 统一路径构建，供路由与页面使用
    permissions.ts             # 纯展示权限判断，输入来自后端
  stores/                      # 确需跨页面的少量客户端 UI 状态
  styles/globals.css           # Tailwind 与主题 token
  test/                        # 共享测试 setup/fixtures
```

- 依赖方向：app → features → 公共 components/hooks/lib；公共层不导入 features/app。feature 内相对导入，跨 feature 只用明确公共出口；多个 feature 互相编排放 app 的组合页，避免环依赖。
- `@/` 仅映射本仓 src，TypeScript/Vite/测试工具保持同一解析；基础组件别名与 shadcn 配置一致，不跨仓用相对路径导入服务端源码。
- 浏览器代码的 strict、索引访问检查、`verbatimModuleSyntax`、`erasableSyntaxOnly` 与 bundler 解析以 [tsconfig.app.json](../tsconfig.app.json) 为准，纯类型使用 `import type`；Vite、Playwright 配置及 E2E 的编译范围见 [tsconfig.node.json](../tsconfig.node.json)。两类入口分别遵循所属配置，不照搬后端 NodeNext 的相对导入后缀规则，也不为绕过错误放宽类型检查。
- 业务代码按功能聚合，查询、表单、组件与页面同 feature；复杂性确实增长再拆文件。不要再建一套全局 services/models/pages 与 feature 重复承载职责。
- 文件/目录 kebab-case，React 组件和类型 PascalCase，变量/函数 camelCase，hook 以 use 开头。沿用现有 shadcn 生成命名，不为一致性重命名依赖文件；优先具名导出，路由 lazy 适配明确导出，避免跨层 barrel 导致循环。

## 2. 页面、路由与导航

使用 createBrowserRouter/RouterProvider，集中在 app/router.tsx 装配 feature 页面并按路由懒加载；菜单读取同份 name/icon/access 元信息。页面不再创建自己的 BrowserRouter，也不在各处维护路径字符串副本。

| 路由层                       | 内容与边界                                                 |
| ---------------------------- | ---------------------------------------------------------- |
| 公开                         | 登录/注册、邀请接受、账号恢复；令牌不写日志/查询缓存       |
| 全局账号                     | 组织选择/无组织/不可用组织；正常账号不能因一个组织停用退出 |
| `/platform/*`                | 平台管理，按平台身份，不嵌入租户业务布局                   |
| `/organizations/:tenantId/*` | 工作台、我的工时、搜索、通知、组织设置                     |
| `.../projects/:projectId/*`  | 概览、需求、任务、迭代、测试、缺陷、工时、设置             |

- 具体路径通过 lib/paths.ts 构建；URL 的 tenantId/projectId 是待访问上下文，须经后端确认/组织切换换取相符上下文。无权页面停止业务请求，显示对应原因，不循环跳登录。
- 任务详情由工作区统一承接，使用 `taskId`、`taskProjectId` URL 参数原地打开可全屏弹窗；构建入口复用 `lib/task-navigation.ts`，不能把背景路由的项目当成目标项目。直接打开与刷新均先加载目标项目再校验任务；旧 `/tasks/:taskId` 路由兼容转入列表背景弹窗。关闭只移除两个任务参数，保留筛选/分页/锚点；浏览器返回和未保存确认行为一致。背景编辑器与任务弹窗共用 `UnsavedNavigationProvider`，业务组件不要另建路由 blocker。
- 状态/负责人/迭代筛选、排序及分页由 URL 表达并校验默认值；局部 tab、临时表单、上传状态留在局部组件。未保存离页确认统一复用，不靠多个不同实现。
- 路由错误边界处理懒加载/未知异常；页面显式覆盖加载、空、失败、无权、只读。归档与终态动作直接遵循规格允许表，不在前端发明新状态或自动联动。

## 3. 数据与请求

链路固定为：页面/业务 hook → feature api → lib/api/client → 服务端。TanStack Query 管服务端数据；需要字段校验或复杂交互的表单优先用 RHF + Zod，简单开关、即时编辑可沿用本地状态，不为统一形式迁移现有表单。共享 UI 状态按实际需要选用现有方案，不为局部状态新增 store 或依赖。一个数据来源不同时复制到 Query、store 和 local state。

- client 统一 base URL（默认同源 /api）、认证、超时/AbortSignal、Problem Details 归一和 requestId；页面不直接 fetch/Axios，不用全局拦截器写业务提示或擅自跳页面。
- 普通请求与文件下载 的预算和路径集中在 [统一 client](../src/lib/api/client.ts)，端到端预算及代理配置见 [部署说明：配置与启动](../../deploy/README.md#配置与启动)。连接等待与流读取沿用统一请求层的取消检查，不在业务页面另设超时；调整时同时核对服务端和代理边界。Query 的缓存时间、轮询和防抖不属于请求超时。
- access token 按认证方案在内存持有，refresh 交 HttpOnly Cookie；不把长期令牌、七牛 Key 写 localStorage 或 VITE_*。Cookie 刷新链路按部署明确 credentials/CSRF 与 CORS。
- 认证阶段 401 统一 single-flight 刷新，最多重放一次明确可重放的请求；刷新明确认证失败才结束会话。网络/5xx/409 保留身份、页面和编辑内容；403 保留全局登录，进入无权/组织停用反馈并清理受限查询缓存，不继续显示已撤权内容；上游存储错误不能触发登出。不可确认是否已执行的写请求先按幂等标识/结果查询处理，文件流不盲目重放。
- GET 文件下载通过 readRawApi 复用刷新与作用域校验；文件传输开始后不自动重放。无幂等保护的写请求遇 401 时恢复凭据并保留当前错误与输入，由用户显式重试；幂等写入 沿用既有一次刷新重放路径。
- Query key 必含数据依赖：如 `[tenantId, projectId, 'tasks', filters]`；组织资源省 projectId，全局/平台资源用独立命名空间。queryFn 传递 signal；切换上下文取消旧请求并隔离/清理对应缓存，不用上一租户 placeholderData。旧 mutation 响应不更新新上下文 UI。
- 所有更新操作的保存 loading 只覆盖写请求；成功后先合并回执、更新版本并恢复操作，后续详情和关联数据重读在后台执行，不等待刷新才结束 loading，也不清空已有内容或重新显示页面骨架。刷新失败独立反馈“已保存、未同步”，重试只读、不重提写入；撤权/对象不存在仍按原规则清理或屏蔽数据。需要版本冲突复核或确认未知写入结果的主动回查，保留其必要等待。
- 需求状态与迭代命令成功后，先将精简结果合并到已加载列表/详情，保留正文与最新版本，再恢复操作；关联查询在后台刷新，刷新失败不改写提交结果。写入前后取消旧详情/列表请求，低版本幂等重放不能覆盖高版本缓存；不以精简结果初始化完整详情缓存。
- 需求普通 PATCH 的返回值按字段合并；documents 仅包含本次变化，null 删除该字段 JSON，其余正文保持。业务模块写入返回增量或单项，不替换已有完整列表；合并集合版本后后台刷新，避免刷新耗时或失败改变已提交结果。
- 任务更新的精简回执只合并到已有列表/详情，保留未返回字段，低版本回执不能覆盖更新缓存，也不能用局部回执初始化完整详情。取消旧读取后应用结果即可结束保存，列表、历史及聚合查询后台刷新；详情已由回执补齐时不再立即读取完整详情。后台刷新失败与写入失败分别反馈。
- 任务详情中的负责人变更成功后立即合并精简回执并结束保存状态，后台读取一次最新详情，再将负责人摘要同步到已加载任务列表；详情重读不阻塞编辑，不显示页面 loading。相关列表、工作台及项目聚合缓存仅标记失效，不立即批量重查，也不刷新工时和状态历史。详情读取失败须明确负责人已保存，普通读取失败保留当前内容，撤权或对象不存在时沿用受限反馈；重试只读详情，不再次提交更新。
- 成功 mutation 按本次作用域失效相关 keys；默认写操作 retry=false。只读查询仅对临时网络/5xx 至多重试一次，401/403/404/409/参数错误不重试；主动取消或切上下文的 Abort 不重试、不弹失败 toast。
- 接口反馈遵守[根编码约定的最高优先级契约](../../AGENTS.md#接口反馈契约项目内最高优先级)与 [UI 反馈规则](ui-design.md#7-全项目页面与表格)：接口交互后的提示（含服务端字段错误、读取失败及已有弹窗内反馈）统一使用分类型 AlertDialog，纯前端字段校验仍在字段旁；常规成功不单独提示，通过数据、状态、表单关闭或导航体现，不把原有成功文案升级为弹窗。409 保留本人输入并说明版本/状态冲突，不能以重新 refetch 自动重置脏表单。相同结果只在负责交互的一层提示一次；关闭只关闭提示，不清除未知结果回查入口或重发写请求。组件复用统一 FeedbackDialog，保留原有查询、提交和恢复职责，不在底层 client 猜测业务反馈。
- 跨 feature 的优先级、任务/需求状态及标签统一使用 `lib/work-item-definitions.ts`，由值集合派生 schema、类型与选项；看板等特定场景的状态子集保留明确业务名称。服务端独立维护业务定义，通过契约核对一致性。
- OpenAPI 类型只从 schema.d.ts 引用，外部不可信值校验后使用；生成接口类型不等于运行时验证。成功对象/分页和错误形状按契约，不把错误统一转成空数组或假成功。
- 表单与边界校验的 Zod `error` 参数、issue 的 `message` 和 `safeParse` 的错误对象按 [Zod 4 错误字段](../../server/docs/development.md#zod-4-错误字段) 区分；不机械替换字段。HTTP 业务错误继续由统一 client 的 `apiError` 解析，调用方式见 [Web README：API与认证](../README.md#api与认证)。

## 4. 权限与公共组件

- 前端权限用于入口/按钮反馈，后端是授权依据。用后端明确角色/能力结果形成统一 can(action, context) 展示判断；未知/加载中按无权处理，不根据浏览器存储旧角色或对象 ID 推测权限。
- 组织、平台、项目权限分开；Owner/Admin 不自动能读所有项目。归档仍可安全管理成员访问，业务写只读；普通成员的工时报表成员维度和他人筛选同时隐藏/禁用，接口也必须拒绝。
- 先做页面局部组件；至少两个真实上下文具有相同责任/交互时再抽共享组件。共享组件通过明确 props/回调传数据，不自行读取项目 store 或调用具体 feature 请求。
- shadcn 原子组件放 ui；通用反馈/布局放 common；可复用状态展示、Markdown、安全图片等放 business。组件来源与 Base UI API 按 [前端约定](../AGENTS.md#修改约定) 和 [components.json](../components.json) 核对；表单业务字段与规则留在 feature，不为减少几行 JSX 制作万能配置引擎。
- 使用函数组件和 Hooks；派生值渲染时计算，用户动作进事件处理器。Effect 只同步外部系统，依赖完整并清理请求/订阅；业务写入不放挂载 Effect，StrictMode 下不能重复提交。
- 稳定业务 ID 作列表 key；避免原地修改 state/缓存。正式任务表格与看板列沿用 TanStack Virtual 3；其他列表按实际规模决定，memo 按测量使用；语义化控件、Label、键盘和焦点按组件能力实现。

## 5. 样式、安全与验证

- UI 开发遵循 [系统 UI 风格规范](ui-design.md) 的对应章节；通用视觉和任务工作区的已确认样式以该文档为准，新增样式决定同步维护同一来源。
- Tailwind v4 采用 CSS-first 配置：Vite 集成见 [vite.config.ts](../vite.config.ts) 的 `@tailwindcss/vite`，主题及 `@theme inline` 映射维护在 [globals.css](../src/styles/globals.css)。沿用当前 CSS 入口，不套用 v3 的 `tailwind.config.*` 和 `@tailwind base/components/utilities` 初始化方式。
- 主题继续使用 CSS 变量，复用已确认 base 色系、shadcn 组件及现有 token；全局样式仅 reset/token，局部样式留组件，不在各处散写重复色值。主题与交互规则见 [系统 UI 风格规范](ui-design.md)。
- Markdown 统一安全渲染和协议白名单，图片只走内部受保护附件引用；使用 Blob/Object URL 时正确释放，失权或切组织清理，不留公共地址。
- UI Mock 放开发/测试边界，遵循契约且生产默认关闭；不把静态数据伪装真实持久化。
- ESLint 9 flat config 至少落实 typescript-eslint 推荐/类型检查规则、react-hooks 推荐和基础 a11y；unsafe Promise/any 等按项目边界约束，格式交 Prettier；用 no-restricted-imports 等轻量规则约束公共层反向导入，例外局部记录原因。
- 单元/组件测试邻近 feature，公共 setup 放 src/test，E2E 放 e2e；重点验证保存冲突/保留草稿、权限反馈、上下文切换与关键用户流程，不为简单透传组件写镜像测试。
- 实际命令见 [package.json](../package.json)，检查方式见 [Web README](../README.md#验证)，按改动选择验证范围见 [根约定](../../AGENTS.md#验证范围)。业务 feature 按用例维护，报告实际执行结果和未验证项。

## 依据及裁剪

- [阿里 F2E TypeScript](https://github.com/alibaba/f2e-spec/blob/main/docs/coding/typescript.md)、[React 规约](https://github.com/alibaba/f2e-spec/blob/main/docs/coding/react.md)：参考类型与组件/Hook 编码原则；不复制其中旧依赖版本、类组件或框架配置。
- [React Effect 指南](https://react.dev/learn/you-might-not-need-an-effect)：用于区分派生计算、事件和外部同步。
- [React Router 7 Data Routing](https://reactrouter.com/7.18.5/start/data/routing)：本项目用其嵌套路由与数据路由入口，业务请求由 Query 统一缓存，避免 loader 和组件重复取数。
- [TanStack Query query keys](https://tanstack.com/query/latest/docs/framework/react/guides/query-keys)：参考 key 的数据依赖表达；具体租户作用域、重试与认证是本项目决定。

核对日期：2026-10-28。目录、提取门槛、认证重放与质量要求均为本项目裁剪；遇资料与已锁依赖不一致，先验证兼容性。
