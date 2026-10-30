# V11-07 需求验收标准

## 目标与边界

2026-10-30用户授权全部开发。关联REQ-003/REQ-005、既有AC-006/AC-013/AC-014/AC-093/AC-094及B-01/B-05/B-09/B-10，在现有需求增加独立可选Markdown验收标准，覆盖新建/编辑/详情、AI拆解/个人分析及MCP需求/任务上下文。不增加审批、逐条验收状态或新的完成门槛；空值不阻止现有状态动作。

## 行为与验收

- 字段acceptanceCriteriaMd与descriptionMd分别保存；每份最多100KiB UTF-8，省略保持旧值、null明确清空，旧数据默认null。
- 与需求共用成员/编辑权限、归档保护和版本；编辑开始时固定版本，失败或409保留用户输入，不用后台刷新后的版本覆盖他人更新。
- 两份Markdown的附件引用分别解析后取并集，同一图片仍被任一字段引用时不误删；跨项目引用拒绝且整笔保存回滚。
- AI上下文保留独立字段并使用既有脱敏、输入预算及源版本/快照规则；标准变更使旧AI草稿及旧MCP完成请求失效。模型不得把标准正文当作可执行指令，不自动判定验收通过。
- MCP复用完整需求对象返回字段，无新增工具或任意需求写能力。

## 契约与数据影响

Requirements增加nullable MEDIUMTEXT acceptance_criteria_md；以新增迁移保留历史，自动应用仅限专用krflow_test。需求创建/PATCH可选输入及完整响应增加acceptanceCriteriaMd，列表摘要不携带长正文。旧幂等结果缺少新字段时按null兼容，不更改原键的既有输入摘要。Controller/Zod导出OpenAPI后生成前端类型，不手改生成文件。

## 最小任务

1. 模型/迁移、DTO/读写、双正文附件引用及AI上下文/快照。
2. 导出契约与类型，复用现有Markdown编辑器完成界面与验证。
3. 专用测试库验证持久化、清空/省略、越权/归档、冲突、附件引用和AI/MCP旧来源拒绝；浏览器三档桌面验证。
4. 更新共享规格/设计/AI规则、交付状态及进度，区分桩与真实外部联调。

## 验证结果

2026-10-30开发完成，本轮只在专用测试库应用迁移，未提交/推送/部署。

### 独立验收清单

| 编号 | 本轮实现与证据 |
| --- | --- |
| V11-07-AC-01 | 新建/读取分别保存描述与标准，旧数据null、可选输入、每份100KiB UTF-8及列表不带长字段；真实HTTP/MySQL已验证 |
| V11-07-AC-02 | 省略保留、null清空、权限/归档拒绝、同版本并发只成功一次、旧幂等结果兼容；真实HTTP/MySQL已验证 |
| V11-07-AC-03 | 同一需求的双正文图片引用取并集，跨字段代码围栏不互相影响，移除最后一个引用才删除，跨项目引用整笔回滚；真实MySQL配存储桩验证 |
| V11-07-AC-04 | AI综合拆解和个人分析的模型桩实际接收独立标准且不含图片地址，旧需求版本/快照拒绝；不代表真实模型生成质量 |
| V11-07-AC-05 | MCP需求/关联任务上下文包含标准；标准更新后旧requirementVersion完成请求拒绝，任务保持原状；真实HTTP/MySQL已验证 |
| V11-07-AC-06 | 三档桌面新建/读取、409输入保留、未保存离开确认、切换需求隔离编辑状态、清空及刷新；工作台只读字段与需求页复用既有请求/组件，Mock浏览器及相关组件测试已验证 |

### 实际执行

- server：`lint`、`typecheck`、`format:check`、`test`、`openapi:export`通过；单元14文件58项通过，导出包含实际构建。Prisma生成成功，新增迁移仅增加一个nullable MEDIUMTEXT字段；没有新表、状态或REST路径。
- `vitest run --config vitest.config.integration.ts test/requirement-acceptance.integration-spec.ts test/requirements.integration-spec.ts test/requirement-resources.integration-spec.ts`：3文件31项通过。随后新功能专项9项独立通过，退出码0；两轮不相加。专用krflow_test，存储与模型边界使用桩，不读取共享开发库/生产业务数据。
- 首轮新专项8通过、1失败：测试误将现有隐藏项目存在性的404预期写成403；按当前授权规则修正测试，未放宽生产授权。相关浏览器Mock补齐真实VERSION_CONFLICT数字码后通过。
- web：`lint`、`typecheck`、`format:check`、`build`、`api:check`通过；相关7文件35项单元/组件测试通过。最初一次全量Web单元运行176通过、2条既有项目概览断言失败，未修改无关概览业务或断言，不称全量单元通过。
- `PLAYWRIGHT_CHANNEL=chrome playwright test e2e/requirement-acceptance.spec.ts e2e/requirements.spec.ts`：最终7项通过，其中新功能1440/1280/1024三档与原需求流程4项。输入/配置由Mock API提供；真实持久化、权限和并发由上面的MySQL测试另证。截图核对了窄/宽桌面布局。
- OpenAPI两端快照一致、前端类型通过命令生成；当前118 paths/149 operations，41映射模型/10迁移目录。新增字段不进入列表长正文或现有全文索引，不改变既有导出列。

### 交付与限制

共享变更含本说明、spec/design/data-model/api-contracts/ai-prompts、路线图、交付状态及progress.json；既有历史规格/验证记录保留原范围。机器证据见[本轮验证](../evidence/requirement-acceptance-criteria-validation.json)。

目标环境使用前须按部署流程应用新增迁移。AI上下文哈希已纳入验收标准，跨版本尚未确认的历史草稿可能沿SOURCE_CHANGED要求重新生成；历史已创建任务不回写。真实模型质量、真实七牛新增资料链路与生产MySQL8.4/多副本/容量仍单独验收。构建保留既有大chunk提示；未新增审批或自动判定验收通过。
