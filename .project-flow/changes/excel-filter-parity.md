# Excel 导出与当前列表筛选一致

## 目标与边界

用户解除此前暂缓，按 REQ-016/AC-059/072、REQ-003/004 及 B-01/B-05/B-09/B-10 补齐任务/需求列表筛选透传。导出全部匹配数据，不受已加载页数限制；看板按页面共用筛选，不将某一列临时条件隐式加入导出；未指定状态时仍包含已取消任务。不新增导出列、排序、后台任务或迁移。

## 行为与验收

- 列表和下载请求复用同一筛选序列化；任务/需求各自现有的状态、优先级、负责人、迭代、未规划、业务编码、标签筛选保持一致，任务继续支持未分配。后端同时补齐父任务和任务截止范围的已有契约筛选。
- 空结果导出仅表头；多批结果完整；不携带列表 cursor，limit 继续仅代表服务端批大小。
- 点击时捕获筛选；切组织/项目或离页取消在途下载。错误、失权和超限保留明确反馈，不提供部分成功文件。
- 每批实时权限重验、5 MiB 源数据及 XLSX 限额、公式文本安全保持。导出依旧 live-batched，不承诺跨批不可变快照。

## 契约与数据影响

既有 .xlsx 路由和 schema 已接受列表筛选，无新增字段/路径/依赖/迁移。修复此前已接受但未应用的 code、labelId、parentTaskId 条件。前端采用生成类型区分任务/需求/工时导出选项。

## 最小任务

1. 列表筛选序列化供列表和导出共用，页面将当前筛选传入既有下载按钮。
2. 导出查询补全遗漏条件，标签以带租户/项目范围的 EXISTS 筛选，避免多标签重复行。
3. 真实 Fastify/MySQL 解析 XLSX，对比列表匹配 ID 集合；组件/API 测试筛选和失败路径；三档浏览器检查 URL 参数与下载。
4. 执行所属应用质量检查，更新交付和进度；不自动提交推送。

## 验证结果

- 专用 krflow_test：`test:integration test/export-filter-parity.integration-spec.ts` 最终 3/3 通过。任务 12 组、需求 9 组条件与真实列表的 ID/total 对照；导出批大小 1，解码 XLSX 验证全部匹配项、空表头、编码/标签/父任务与日期组合、多标签无重复。非法游标、冲突过滤和项目非成员拒绝。
- 原有导出专项独立运行：`test:integration test/audit-exports.integration-spec.ts -t 'declares Excel|exports the same|restricts time export|holds heavy-query|releases admission|stops a real HTTP|bounds source'` 7 通过、2 个无关审计测试跳过；不冒充全文件通过。覆盖权限、公式文本安全、断连/取消、撤权和字节上限。
- Web 全量 45 文件 219 项通过；测试自身 lint 调整后导出专项独立复测 8/8。Server 单元 17 文件 68 项通过。两端 lint/typecheck/format/build、Web api:check、git diff --check 通过；没有新 schema/Controller 声明，不重复导出契约，已核对两端现有快照相同。
- 复用仓库 Playwright：Chrome 1440/1280/1024 三档 3/3 通过，验证任务看板/需求筛选参数、未带分页、工时日期、文件名和完整 XLSX fixture 字节；截图核对 1024px 工具栏。业务 API 为 Mock，不能当作真实页面数据与工作簿内容对照证据，该部分由上述 MySQL 测试覆盖。
- 新版后端已加载开发环境；真实 HTTP 在 LOAD110K 合成项目按 code 导出任务、需求，解码各一条精确匹配记录通过。临时认证会话 finally 清理，无业务数据变更。
- 初次浏览器检查因缺 Chromium 未启动，切换本机 Chrome 后遇旧 Vite optimizer 缓存，使用 --force 重启开发服务后通过；未改 Vite 配置或依赖。初次测试的 Blob realm/Spinner 定位及测试 lint 问题已修复。
- 保留原 5 MiB 与 live-batched 边界，未验收 11 万条全量文件导出容量、生产部署或原生 Excel/WPS；既有前端大 chunk 警告仍在。未提交/推送。
- [机器证据](../evidence/excel-filter-parity-validation.json)。共享文档同步：spec.md、design.md、delivery-status-sync.md、progress.json；frontend-audit-exports.md 标注历史遗留已由本增量关闭。
