# 表格紧凑行高、边框与首尾固定列

## 目标与边界

按用户 2026-11-02 反馈，任务与需求列表统一默认 44px 行高；通用 DataTable 支持边框模式以及独立配置首列/尾列固定，任务列表启用边框及首尾固定。沿用 REQ-003/004 的列表展示与当前设计，不修改业务状态、权限、接口或依赖。

## 行为与验收

- 任务不再覆盖通用默认行高，标题、子任务标记及标签同一行展示，长标题省略并保留完整提示。
- `bordered` 默认 false，启用后表头与数据单元格显示纵向分隔线，原横向分隔线保留。需求列表维持默认模式。
- `stickyFirstColumn` 默认 true，新增 `stickyLastColumn` 默认 false，两个开关独立；按当前可见列固定边缘，显隐/列宽调整后仍保持正确位置。单列且同时启用时采用左固定。
- 任务启用首尾固定（编码/截止日期）和边框。固定单元格保持不透明背景及边界分隔，表头在数据之上；滚动、虚拟渲染、行内编辑与列偏好保持。

## 契约与数据影响

仅前端展示与可选组件 props；无 API、后端、数据库、依赖变化。

## 最小任务

1. 通用边框与独立首尾固定。
2. 任务采用 44px 单行内容及边框/固定列配置。
3. 相关组件、任务/需求交互回归，三档视口核对实际行高、边框和横向滚动固定位置。

## 验证结果

2026-11-02 本地验证：

- `pnpm test -- src/components/common/data-table.test.tsx src/features/requirements/requirement-list-page.test.tsx src/features/tasks/task-list-page.test.tsx`：3 文件 21/21 通过。
- Chrome Mock API 最终独立一轮 12/12 通过（任务专项 7 项、需求表格回归 5 项）：1440×900、1280×720、1024×768，任务/需求实际行高均为 44px；任务表头/单元格纵向边框、首尾表头及数据单元格横滚位置不变；隐藏末列后当前可见末列继续右固定；列宽/显隐持久化与状态/优先级固定菜单、版本及筛选同步回归通过。任务夹具含子任务和两标签，单行内容不撑高。
- 首轮固定尾列验证发现末列拖动手柄向右突出 4px，额外撑出滚动宽度并使尾列移动 4px；已将最后一个手柄收于表内。最终 12/12 为修复后独立结果，不累加初轮 10/12。
- 相关 ESLint、受影响文件 Prettier、`pnpm typecheck`、`pnpm build`、`git diff --check` 通过；构建仅保留已有大 chunk 提示。

截图见 `evidence/table-compact-browser/tasks-1440.png`、`tasks-1280.png`、`tasks-1024.png`；[机器记录](../evidence/table-compact-validation.json)记录命令及边界。业务数据为 Mock；真实 API、触屏和生产容量未由本次验证替代。无后端/契约/依赖变更，未提交、推送或部署。

共享文档包含本说明、当前 `design.md`、`changes/delivery-status-sync.md`、`progress.json`、原任务表格说明的后续链接及机器记录；保留原 68px/测试结果历史。

## 固定首列分隔线去重（2026-11-02）

用户截图反馈任务首列右侧比需求粗。原因是任务启用 `bordered` 后，首列的 1px 右边框与固定列向外绘制的 1px 阴影相邻叠加；需求默认模式只有阴影。通用组件统一判断普通右边框：固定首列由现有阴影单独承担分隔，不再添加右边框；其他列边框保持，固定尾列的左阴影与前一列右边框在原位置重合，横滚后仍提供固定边界。沿用 REQ-003/004，无业务、契约或依赖变更。

验证：Chrome Mock API 任务/需求专项独立一轮 12/12 通过（输出 `evidence/table-divider-browser/test-results`），三档视口检查表头与数据首列没有额外右边框、首尾 1px 分隔阴影和横滚固定位置；既有列显隐、列宽、行内编辑及筛选同步回归通过。核对三档任务截图，首列分隔线为单线。受影响两文件 ESLint/Prettier、`pnpm typecheck`、`pnpm build` 通过；构建仍有原大 chunk 提示。仅展示修复，未重跑后端或真实 API 联调，未提交、推送或部署。

## AIMCP-T-2：滚动条按滚动显示（2026-11-02）

任务通过 AIFlow MCP 实时读取，关联 REQ-003/004 的列表展示、SRC-026 虚拟列表与 NFR-004。原 `overflow-auto` 使用系统原生滚动条，Windows 默认轨道占据包括表头在内的整个视口，无法保证默认隐藏。

通用 DataTable 复用已安装的 Base UI ScrollArea，隐藏原生滚动条，叠加仅在对应方向滚动/拖动时显示的轨道；停止后淡出，单纯悬停不显示，不溢出时不生成对应轨道。纵向轨道从 40px 固定表头下沿开始，横向轨道位于表体底部、计数栏上方，不预留滚动条槽。表头与数据继续共享原生 viewport，保留原表格语义、键盘滚动、首尾固定、列宽/显隐、分页和虚拟化。Content 直接渲染为原 table 并观察尺寸变化，保证调整列宽、显隐和追加页后重新计算轨道。

任务已通过 MCP 从待办更新为进行中（version 2）。无业务状态规则、API、后端、数据库或依赖变更；现有暂存内容保留，不自动提交、推送或部署。验证完成后单独展示结果，待用户明确确认再调用 `complete_my_task`，不从“开始执行”推导完成确认。

验证结果与三档截图记录于 [本轮证据](../evidence/table-scrollbars/validation.json)；历史测试轮次不累加：

- 修复前 Chrome 用例在 `scrollbar-width: auto` 上失败，复现默认原生轨道未隐藏；修复后最终独立一轮 13/13 通过（`PLAYWRIGHT_CHANNEL=chrome`，输出 `evidence/table-scrollbars/final-regression-results`）。覆盖三档 1440×900、1280×720、1024×768 的默认/悬停隐藏、双向滚动显示/停止淡出、纵轨避开表头、鼠标拖动和键盘滚动、无溢出不生成轨道、首尾固定、分页虚拟化、筛选重置、列偏好与行内编辑。三档任务和需求截图已核对。
- `pnpm test -- src/components/common/data-table.test.tsx src/features/requirements/requirement-list-page.test.tsx src/features/tasks/task-list-page.test.tsx`：3 文件 21/21 通过。
- 三份受影响代码 ESLint/Prettier、`pnpm build`（含 TypeScript 项目检查）和 `git diff --check` 通过；构建保留原大 chunk 提示。新增证据/本说明格式与 JSON、链接目标检查通过。`design.md`、`delivery-status-sync.md`、`progress.json` 的 Prettier 检查仍失败，已核对原暂存版本同样失败，本次只增量更新、不整文件重排。
- 首轮双向检查未触发宽屏横向溢出，随后补列宽调整并发现动态内容需主动测量；已由 Content 尺寸观察修复。任务专项首轮因测试定位误写“标题”而等待不存在控件超时，已改用实际“任务”列；最终 13/13 为纠正后独立完整结果，不把失败或中断轮次计为通过。

浏览器业务数据为 Mock；真实后端 UI 联调、触屏、Edge 与生产容量未执行。MCP 任务读取及开始状态回写是真实服务调用，与 Mock UI 分开记录。共享文档为本说明、`design.md`、`changes/delivery-status-sync.md`、`progress.json` 及本轮证据；未提交、推送、部署。

2026-11-02 13:56（Asia/Shanghai），用户在查看上述交付与验证结果后明确指令“标记为完成”。通过 `complete_my_task` 将 `AIMCP-T-2` 更新为 `done`（version 3），交付摘要、21 项组件/13 项 Mock 浏览器检查、实际格式失败及未验收范围随评论写入。随后 `get_task_context` 读取核实为 done，返回及评论 ID 见 [完成回写证据](../evidence/table-scrollbars/task-completion.json)。首次调用返回结果未知，读取仍为 version 2 后仅以原始请求和同一幂等键重试，最终一次完成，未重复添加评论。

后续用户已授权本地提交，本轮只提交 AIMCP-T-2 相关代码、回归测试、共享文档和两份 JSON/九张截图证据，最终提交以 `dev-hotfix` 的 Git 记录为准；本地 `.aiflow.json`、中间测试产物和无关文档修改不纳入。未推送、部署，上述“未提交”为验证及完成回写时的历史状态。

## 固定尾列表头浮线（2026-11-08）

用户截图反馈任务列表“截止日期”表头文字左侧多出一条短竖线。原因是横向溢出时固定尾列按 `right: 0` 压在前一列之上，而被压住那一列的列宽拖拽手柄提示线（`::after`，`z-index: 20`）仍画在固定列表头之上，于是仅表头出现一条约 24px 的孤立竖线；数据行没有该伪元素，所以只有表头异常。固定列遮挡相邻列属于既定行为（首尾固定配合横向滚动），本次只处理浮线，不改固定策略、列宽与边框样式。

处理：表头固定列单元格层级由 1 提升到 21（高于手柄的 20），被压住列的分隔线随之被盖住；数据行与合计行仍保持 1，避免固定数据单元格盖到粘性表头。沿用 REQ-003/004 的列表展示与 [表格紧凑行高、边框与首尾固定](#表格紧凑行高边框与首尾固定列)；无业务规则、API、后端、数据库、依赖变更。

验证：Chrome + Mock API，1440×900（表宽 1176、视口 1150，溢出 26px，可稳定复现）修复前后同一区域像素扫描，修复前被覆盖列分隔线在固定列表头内出现 24px 竖线，修复后只剩列边界单线；1600×900 不溢出场景无变化，固定尾列左分隔阴影与列宽拖拽手柄（`调整状态列宽`）仍在。`vitest run data-table.test.tsx` 12/12（含新增“固定表头单元格层级高于列宽手柄”用例）、`task-list-page.test.tsx` 与 `requirement-list-page.test.tsx` 27/27 通过；两个受影响文件 ESLint、Prettier 与 `tsc -b` 通过。真实后端 UI、触屏、Windows 原生滚动条与 Safari 未验证，未提交、推送或部署。
