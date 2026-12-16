# Server AI 编码约定

适用 `server/` 后端应用，同时遵循 [根约定](../AGENTS.md)。按用户需求、现有实现和有效文档直接开发；验证范围按根约定执行。

## 代码定位

| 查找目标             | 入口（相对 `server/`）                                                                                                                                                                                                                                                            |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 启动、全局装配与配置 | [src/main.ts](src/main.ts)、[setup-app.ts](src/bootstrap/setup-app.ts)、[app.module.ts](src/app.module.ts)、[environment.ts](src/config/environment.ts)                                                                                                                           |
| 身份与实时授权       | [identity/](src/modules/identity/) 管账号、认证与 Actor；[access/](src/modules/access/) 管组织/项目访问与锁保护                                                                                                                                                                   |
| 组织与平台租户管理   | [workspace/](src/modules/workspace/) 管组织设置、成员、邀请、组织切换与平台租户管理；项目管理在 [projects/](src/modules/projects/)                                                                                                                                                |
| 业务对象             | [src/modules/](src/modules/) 下的 `requirements`、`tasks`、`iterations`、`testing`、`defects`、`timesheets` 等模块各自拥有业务规则                                                                                                                                                |
| 需求资料与预览       | [requirement-resources.service.ts](src/modules/requirements/requirement-resources.service.ts)、[requirement-preview.service.ts](src/modules/requirements/requirement-preview.service.ts)；ZIP 校验及文件清单在 [prototype-bundle.ts](src/modules/attachments/prototype-bundle.ts) |
| 需求/任务共用命令    | [work-items/](src/modules/work-items/) 承载共用状态、策略、业务编码及命令编排；修改状态动作时同时核对具体业务模块                                                                                                                                                                 |
| 概览、工作台与搜索   | [insights/](src/modules/insights/)；前端 `workbench`、`search` 等 feature 在此对应服务端查询能力                                                                                                                                                                                  |
| 附件、通知与后台任务 | [attachments/](src/modules/attachments/)、[notifications/](src/modules/notifications/)、[jobs/](src/modules/jobs/)；富文本编解码与校验在 [common/rich-text/](src/common/rich-text/)                                                                                               |
| 存储与数据库适配     | [src/infrastructure/](src/infrastructure/)                                                                                                                                                                                                                                        |
| SpecFlow 开发者 REST | [developer-access/](src/modules/developer-access/) 管令牌、会话及开发者业务入口，复用现有业务服务                                                                                                                                                                                 |
| 数据模型与接口契约   | [schema.prisma](prisma/schema.prisma)、[migrations/](prisma/migrations/)、[openapi.json](openapi.json)；导出入口为 [openapi-export.ts](src/openapi-export.ts)                                                                                                                     |
| 测试                 | 单元测试邻近实现；[test/](test/) 放 HTTP 与专用 MySQL 集成测试；命令与环境见 [README](README.md#验证与契约)                                                                                                                                                                       |

前后端模块名称并非逐一对应，跨应用修改时沿 Controller/Service 与前端 API 调用核对实际归属。

项目规则读写与并发版本校验由 [ProjectCodingRulesService](src/modules/projects/project-coding-rules.service.ts) 统一处理，开发者 REST 复用该服务。[需求同步](src/modules/developer-access/developer-requirement-sync.service.ts)在同一事务内按项目权限读取需求、目录、关联任务和规则版本。本人任务和缺陷的编号筛选属于开发者上下文查询，保留项目访问、负责人和游标作用域。

工作日历由 `timesheets/work-calendar.service.ts` 读取同模块 `data/cn-work-calendar.rules.json`，按可见日期范围计算节日及农历；网页日历与日报当天查询共用结果，组织工作周独立判断。

工时填报开发者接口在 `developer-timesheets.controller.ts`，复用 `TimesheetsService.reportDay/submitReport` 和工时模块 DTO；日快照绑定本人和日版本，批次与单笔共用工时、日汇总及审计写入。

## 修改约定

- 新增或调整业务操作时按 [权限体系速览](../docs/permissions.md) 核对主体、作用域、对象关系和状态；明确时复用现有校验，不明确时按根约定请用户确认场景并回写产品权限矩阵。授权变化补直接相关的允许/拒绝路径；等价判断可共享，已注明的角色条件及幂等复核差异保持原样。
- 按本次目标读取 [NestJS 开发规范](docs/development.md) 对应节，已在上下文中且未变化的章节直接复用，不因编辑多个文件通读整份。业务按 feature module 组织，按需创建。
- 沿用现有技术栈，版本以 `package.json` 和锁文件为准；数据库与外部服务的实际兼容性按目标环境验证。
- Controller 处理 HTTP，Service 编排用例和业务规则；通过 DI 获取依赖。默认直接使用注入的 PrismaService，不预建通用 Repository/BaseService/CQRS 层。
- 请求分工、增强器注册及 DTO/schema/响应声明遵循开发规范第 1、2 节，运行时校验与 OpenAPI 共用规则来源，返回显式响应对象。
- 身份上下文使用验证后的 [Actor](src/modules/identity/actor.ts)；tenantId、成员资格、项目权限及归档在服务端实时重验。Singleton provider 不保存请求用户/租户到可变成员变量。
- 对象读写、列表、统计、导出、文件及后台执行均守租户/项目范围；授权和状态条件在业务提交时再校验，拒绝跨对象关联。
- 状态动作、版本、幂等及原子提交遵循开发规范第 3 节；短事务、外部调用补偿、上传和后台任务遵循第 4 节。
- API 变化按 [契约同步流程](../README.md#接口契约) 更新；后端 `openapi:check` 检查源码与快照，前端 `api:check` 检查快照与类型，二者不能替代。
- 测试设计遵循开发规范第 5 节；数据库测试按 [专用库约束](README.md#初始化与数据库) 只清理自身 fixture。选直接相关文件或用例，保留数据库测试串行及隔离；`-t` 仍运行文件准备与清理。普通 Service 整理不默认执行整套 HTTP/数据库测试、契约检查或构建；权限、状态、数据与事务变化及授权/幂等提取仍验证相关关键路径，ego-browser 页面验收不能代替这些服务端测试，也不要求再叠加同流程的浏览器 E2E。已有充分覆盖的结果按根约定复用。构建不覆盖测试类型，命令覆盖关系见 [README](README.md#验证与契约)。

启动、数据库与检查方式见 [Server README](README.md)，当前契约见 [OpenAPI](openapi.json)。继续开发前核对相关模块、schema、迁移与测试；模块测试、HTTP 桩、专用 MySQL、真实七牛以及生产部署验收分别报告。编码助手仅提供 SpecFlow REST，历史 MCP 路由及协议执行器已移除。
