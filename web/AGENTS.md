# Web AI 编码约定

适用 `web/` 前端应用，同时遵循 [根约定](../AGENTS.md)。按用户需求、现有实现和有效文档直接开发；验证范围按[根约定](../AGENTS.md#验证范围)执行。

## 代码定位

| 查找目标             | 入口（相对 `web/`）                                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 应用启动与全局设施   | [src/main.tsx](src/main.tsx) → [src/app/app.tsx](src/app/app.tsx)；[providers.tsx](src/app/providers.tsx) 装配 QueryClient、主题与认证生命周期                              |
| 路由、菜单与路径     | [router.tsx](src/app/router.tsx)、[navigation.ts](src/app/navigation.ts)、[paths.ts](src/lib/paths.ts)；任务弹窗导航在 [task-navigation.ts](src/lib/task-navigation.ts)     |
| 登录、组织与项目访问 | [src/app/layouts/](src/app/layouts/)、[auth-lifecycle.tsx](src/app/auth-lifecycle.tsx)、[src/lib/auth/](src/lib/auth/)；交互页面在 [auth](src/features/auth/) 等 feature    |
| 业务页面与数据       | [src/features/](src/features/) 按业务聚合，通常包含页面、`api.ts` 和 `queries.ts`；工作台、需求、任务、迭代、测试、缺陷与工时分别在对应 feature                             |
| 公共业务定义         | [work-item-definitions.ts](src/lib/work-item-definitions.ts) 统一优先级、任务/需求状态、schema 与展示标签；场景专用状态子集保留在所属业务策略                               |
| HTTP、认证刷新与错误 | [src/lib/api/client.ts](src/lib/api/client.ts)；API 类型在 [schema.d.ts](src/lib/api/schema.d.ts)，输入快照为 [openapi.json](openapi.json)                                  |
| 公共组件与主题       | [src/components/ui/](src/components/ui/)、[common/](src/components/common/)、[business/](src/components/business/)；主题在 [src/styles/globals.css](src/styles/globals.css) |
| 编码助手接入与分发   | [developer-access feature](src/features/developer-access/)，协议与 Skill 分发入口见 [接入说明](docs/developer-access.md)                                                    |
| 测试                 | 单元/组件测试邻近 feature 或公共实现；[src/test/](src/test/) 放公共 setup，[e2e/](e2e/) 放浏览器测试；命令见 [README](README.md#验证)                                       |

项目编码规则在 [project-coding-rules-page.tsx](src/features/projects/project-coding-rules-page.tsx)，个人工时周/月视图在 [timesheets/](src/features/timesheets/)，业务对象的「复制给 AI」指令在 [ai-work-item-reference.ts](src/lib/ai-work-item-reference.ts)。

## 修改约定

- 新增或调整操作入口前按 [权限体系速览](../docs/permissions.md) 核对已有依据；明确时直接沿用，不明确时按根约定请用户选择具体场景。按钮和提交入口使用一致的对象级资格及归档条件，补受影响角色的组件用例，不以菜单隐藏代替后端授权。
- 按本次目标读取 [前端开发规范](docs/development.md) 的对应节；入口链和业务 feature 边界按其执行。上下文已有且未变化的章节直接复用，不因编辑多个文件重读整份规范。
- 修改 UI 前，必须读 [系统 UI 风格规范](docs/ui-design.md) 对应章节；删除配色、下拉/搜索/滚动、任务弹窗及任务列表/看板按其中已确认规则实现。
- 沿用现有技术栈，版本以 `package.json` 和锁文件为准；依赖兼容要求见开发规范，不因参考资料使用新版本而升级。
- 页面仅组合展示和交互；业务请求在 feature api/query 文件，底层网络只在 `src/lib/api`，跨业务组件不能反向依赖具体 feature。
- 路由与菜单读取同份元信息；路由、任务弹窗导航及平台/账号/组织/项目分层遵循开发规范第 2 节。
- 每个租户/项目查询 key 带完整作用域；切换组织项目取消旧请求并隔离缓存，旧响应不能更新新页面。
- 接口交互后的提示先遵守[根编码约定的最高优先级反馈契约](../AGENTS.md#接口反馈契约项目内最高优先级)：统一使用区分消息类型的 AlertDialog，已有弹窗内反馈亦然。认证刷新、请求重放及表单状态遵循开发规范第 3 节；保留编辑内容，清理失权数据，写请求不盲目重试、冲突不自动覆盖。
- 先复用本地 shadcn 基础组件，再做局部业务组件；共享组件提取、Hooks 和 Effect 边界遵循开发规范第 4 节。
- 新增或核对组件 API 时，先查本地实现和 [components.json](components.json)，再按需查 [shadcn 资料索引](../docs/shadcn/llm.txt)。本项目采用 Base UI，通用资料中的 Radix 示例不能直接混用；具体 API 以已安装版本为准。
- Markdown、富文本及附件展示复用现有受保护组件，安全与资源清理遵循开发规范第 5 节。
- 接口变化按 [契约同步流程](../README.md#接口契约) 更新；后端 `openapi:check` 检查源码与快照，前端 `api:check` 检查快照与类型，二者不能替代。行为不变的内部重构不默认执行契约检查或构建。
- 页面交互变化按[页面交互细则](../docs/rules/verification.md#页面交互)选择验收方式。命令与覆盖关系见 [README](README.md#验证)。

页面入口、启动与检查方式见 [Web README](README.md)。继续页面开发或判断缺口时核对相关路由、feature 和测试。
