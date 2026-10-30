# 任务、需求与工时统一 Excel 导出

## 目标与边界

2026-10-30 用户要求全部 CSV 导出改为 Excel。关联 SRC-027、REQ-016、AC-059、AC-072、AC-095。正式看板/列分页虚拟化、列表筛选透传和 AI 提示词虚拟预览先记待办，本轮不实施。

## 行为与验收

三个页面下载真实 `.xlsx`，保留原列、项目范围、工时日期区间与权限。工作簿包含表头、冻结首行及筛选；空结果仍生成有效工作簿。ID/日期为文本，工时/估算为数字且显示两位小数；公式前缀只作为文本，不添加改变原值的单引号。

拒绝无权导出，工时仍仅项目管理者可导出。沿用逐批实时权限重验、重查询准入和稳定 ID 游标；各批独立短事务，不承诺不可变快照。取消后停止后续批次，已发出的数据库查询结算后释放准入。

ExcelJS 在有界内存生成工作簿，再交给下载流；源表头与每行 JSON 的 UTF-8 字节累计、输出 ZIP 文件分别限 5 MiB，超限 EXPORT_TOO_LARGE。生成期间失败或撤权不提供成功工作簿；不新增临时文件、后台队列或数据库迁移。

## 契约与数据影响

- `GET .../exports/{tasks,requirements,time-entries}.xlsx` 替换原 `.csv` 路由，operationId 为 `exportTasksExcel` / `exportRequirementsExcel` / `exportTimeEntriesExcel`。
- 响应 `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`、相应 `.xlsx` 附件名；仍不套 JSON 成功壳，错误沿统一处理。
- 查询参数、权限及数据表不变；前端仍保留列表筛选透传的已知缺口，工时日期继续传递。
- 服务端固定新增 `exceljs 4.4.0`；前端不引入工作簿依赖；Controller 导出 OpenAPI 后同步前端快照与类型。

## 最小任务

1. XLSX 工作簿生成、响应头与大小边界，替换 CSV 生成器。
2. 三个下载入口/文件名及共享组件同步。
3. 契约生成、文件回读/权限/取消测试，更新根共享规格与待办状态。

## 验证结果

- 后端：`db:generate`、`typecheck`、`lint`、`openapi:export`（含 build）通过。首次安装后 Prisma Client 与 schema 不同步，重新生成后恢复。完整单元 54/54 通过；最终工作簿专项 4/4 通过，覆盖空表、中文/换行、文本 ID/公式前缀、数字工时及输出大小上限。
- 前端：`api:generate` / `api:check`、`typecheck`、`build`、变更范围 ESLint 与 Prettier 通过；导出/任务/需求/工时关联单元 50/50 通过。按既有 lockfile 恢复缺失依赖链接，未改变前端依赖或 lockfile；安装进程长时间未退出后终止，以实际类型/构建结果为准。
- 真实专用 MySQL + Fastify：首次关联全跑 19 项中 16 通过、3 失败。两项审计失败为平台审计固定 action 命中已有 3 条、保留期清理全局旧记录导致固定余量断言失败；本轮不修改审计业务/清除已有数据。另一项准入测试仍按旧的单租户单槽假设，现已按当前 3 槽预算显式占住其余两槽。最终导出专项 **7/7 通过、2 项审计未重跑**；安全回归 **10/10 通过**（首次全跑中的独立文件），不能合称完整集成通过。
- 浏览器：复用仓库 Playwright，Mock 接口下载真实 XLSX fixture，**3/3 通过**（1440/1280/1024 三档，每档需求/任务/项目工时均验证按钮、下载文件名与完整字节，工时另验日期透传）。已检查导出按钮截图；该结果不代表真实浏览器连接测试库或原生 Excel/WPS 打开验收。
- 全局 Web lint 仍有原有 `project-overview-dashboard.tsx:61` 冗余 region role 错误，未扩展到本轮之外修复。构建仍提示既有大 chunk；不作为导出失败。
- 共享文档同步：spec r15、design r7、API 契约 r7、技术选型、当前交付/进度、根及应用 README/根 AGENTS；旧规格/设计/API 快照与原 CSV 交付测试记录保留。
- 未执行生产负载/容量、原生 Excel/WPS 或生产部署；没有提交、推送或迁移。

收尾静态核对：两端 OpenAPI 完全相同（116 paths / 146 operations），三条导出均为 `.xlsx`；进度 JSON 可解析、当前规格/设计/API 摘要一致；146 个当前修改文档本地链接及 `git diff --check` 通过。
