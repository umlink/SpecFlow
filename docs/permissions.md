# 权限体系速览与维护约定

本文供新会话及功能开发快速定位权限依据。具体操作规则统一维护在 [产品设计：权限矩阵与保留差异](product-design.md#操作权限矩阵)，不在本文复制完整矩阵。本文记录现有规则与后续维护方式，不引入权限配置平台或审批流程。

## 快速认识

- 作用域分为全局账号、平台、组织与项目；产品经理、开发、测试是业务分工，不是额外授权角色。平台管理员不自动获得项目内容读取权。
- 服务端实时验证账号、凭据、组织及项目成员资格。组织 Owner/Admin 的项目管理能力与项目内容访问分开，非项目成员的管理入口不能用于读取业务内容。
- 项目角色为 leader、admin、member；可设置多名项目管理员。管理员拥有日常项目管理与全部成员工时管理权；管理员任免、负责人交接和归档恢复仅负责人及组织 Owner/Admin 可操作。管理员只能添加/移除普通成员，不能移除负责人、管理员或自己。
- 对象操作继续检查本人关系、源状态、归档和版本；有项目访问权不等于可以编辑所有对象。归档通常允许读取，业务写入拒绝，必要成员管理、交接和恢复沿既有例外执行。
- 网页、SpecFlow、导出、附件、统计和后台任务均按实际数据范围授权；HTML/ZIP 交互稿沿用需求资料规则，ZIP 内部资源请求也须实时校验项目访问与预览修订；SpecFlow 任务/缺陷回写还校验当前负责人，并禁止通过编码助手关闭缺陷。
- 用例永久删除是已确认的新操作：创建者或项目管理者可删启用/停用用例，任何关联缺陷拒绝；仍受项目可写、需求未取消、实时访问和版本检查。保留审计及来源快照，Skill 逐项确认；其他对象不新增 SpecFlow 删除入口。
- 前端能力提示从后端项目结果与对象关系组合，服务端在提交时重验；URL、隐藏按钮和旧会话角色不构成授权。
- 管理者判断有保留差异：`isProjectManager` 包含有效项目管理员，负责人路径同时检查 ID 与 leader 角色；`canGovernProject` 保留负责人及组织 Owner/Admin 的专属操作；缺陷等旧规则保留 `leaderId` 匹配方式。幂等重放也存在按模块区分的复核语义，详见产品设计的 [保留差异](product-design.md#本次确认保留的规则差异)。禁止在普通重构中自动统一这些差异。

## 新增与变更如何决定权限

1. 先查产品设计中的对应操作、作用域和保留差异，再核对目标 Service/策略、前端能力判断及相关测试。最新明确用户决定优先；文档与实现冲突时指出具体位置，不自行扩大或收紧权限。
2. 已有依据明确覆盖本次主体、动作、数据范围、状态和调用入口时，直接沿用并开发验证，无需用户重复确认。新增按钮、页面或接口不必另建一套权限逻辑。
3. 遇到未定义操作、规则冲突，或无法判断是否允许访问他人明细、跨作用域数据、归档写入及新调用入口时，向用户提出具体权限场景和少量可选方案，说明各方案沿用哪些规则、是否新增或调整权限及影响范围。已有明确授权不重复询问；仅等待依赖此决定的实现，继续独立工作。
4. 用户选择后，将决定反向更新到产品设计的对应矩阵或差异说明；速览、源码入口或通用维护要求变化时再同步本文及 AGENTS.md。随后落实对应前后端策略与针对性测试，交付说明具体变化。无需新增阶段报告、进度文件或通用权限引擎。

“保持现有权限不变”的重构应保持允许/拒绝结果、归档例外、错误优先级与幂等重放语义；纯事实判断可以共享，包含对象关系、状态或入口限制的策略仍由业务模块负责。

## 开发与最小验证

- 身份由 Guard 验证，账号/组织/项目访问复用 `AccessService`，对象规则放在所属 Service 或小型策略函数；共享函数消费已验证上下文，不代替实时资格与作用域校验。
- 关联对象须同组织、同项目；列表、明细、统计、导出、附件和 Skill 来源读取使用对应授权过滤。关键写入在事务内沿用既有权限、源状态、版本及锁保护。
- 前端复用当前项目结果和对象关系，覆盖加载、失权与归档状态；按钮可用性及提交入口使用一致条件，不能把项目级 `canWrite` 当作对象级编辑权。
- 从实际变更选择代表性允许/拒绝用例：涉及本人关系时比较本人和无关成员，涉及管理资格时比较管理者和普通成员，涉及归档或撤权时补相应路径；不机械遍历所有角色与状态组合。
- 前端能力修复优先组件测试；后端授权或事务校验变化使用相关专用数据库测试。纯等价判断提取以事实组合单测和直接受影响的现有回归验证。仅涉及竞态时补并发验证，未改幂等重放时不扩展该测试范围。命令与检查复用按 [根验证约定](../AGENTS.md#验证范围) 执行。

## 实现与测试入口

| 查找目标                   | 入口                                                                                                                                                                                                                                                                         |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 身份、作用域与管理资格     | [AuthGuard](../server/src/modules/identity/auth.guard.ts)、[AccessService](../server/src/modules/access/access.service.ts)、[isProjectManager](../server/src/modules/access/project-permissions.ts)                                                                          |
| 对象级策略                 | [缺陷](../server/src/modules/defects/defects.service.ts)、[工作项命令](../server/src/modules/work-items/work-item-commands.service.ts)、[工时](../server/src/modules/timesheets/timesheets.service.ts)、[附件文档](../server/src/modules/attachments/attachment-document.ts) |
| 前端能力提示               | [项目访问提示](../web/src/features/projects/use-project-access.ts)、[缺陷编辑资格](../web/src/features/defects/permissions.ts)                                                                                                                                               |
| 基础隔离与撤权             | [项目访问](../server/test/read-project-access.integration-spec.ts)、[安全回归](../server/test/security-regression.integration-spec.ts)、[读取与撤权竞争](../server/test/read-scope-concurrency.integration-spec.ts)                                                          |
| SpecFlow 用例与对象维护    | [新增维护与删除](../server/test/developer-work-items.integration-spec.ts)、[用例生命周期](../server/test/testing-lifecycle.integration-spec.ts)                                                                                                                              |
| 对象与入口回归             | [工时](../server/test/timesheets.integration-spec.ts)、[SpecFlow 缺陷](../server/test/specflow-defects.integration-spec.ts)、[开发者任务回写](../server/test/developer-task-writeback.integration-spec.ts)                                                                   |
| 本次前端权限与等价判断回归 | [缺陷](../web/src/features/defects/defect-permissions.test.tsx)、[管理资格事实](../server/src/modules/access/project-permissions.spec.ts)                                                                                                                                    |

新用例删除的同键回执仍复核实时项目写权限；对象已删除时仅返回同一操作者原操作成功结果，不再次执行删除。此为新操作自身语义，不统一历史模块重放策略。任务、缺陷的 SpecFlow 字段更新继续限制当前本人负责人，项目管理身份不能绕过。
