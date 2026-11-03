# SpecFlow 本人缺陷处理与人工关闭边界

## 目标与边界

用户要求Skill自动读取本人缺陷并支持执行修复，修复主流程为待处理→处理中→已修复；开发人员或AI测试通过后可标记已修复，由测试人员在平台手动关闭。沿V11-16、缺陷管理方案、B-01/05/09/10，扩展现有specFlow-apply/verify/finish/status，不新增指令、角色、表或迁移。发现旧MCP更新工具允许closed，与本轮决定冲突：同步收紧其输入及业务服务，个人令牌均不能关闭；用户进一步确认网页人工回归/关闭沿既有权限：报告人、负责人或项目管理者可手动关闭，不新增测试专职角色。

## 行为与验收

- “我的缺陷/处理我的缺陷”先跨当前组织可读活动项目分页读取分配给本人的待处理项，无需先选项目；只读查询不自动修复。有明确缺陷/范围授权则执行，否则展示候选并选定，不无限循环领取新缺陷。
- 读取最新详情、复现/预期/实际/环境、关联对象与来源测试证据，核对目标仓库。明确开始后本人可置处理中；设计待决保留待确认，不虚构代码修复。
- 验证如实区分通过、失败、跳过/未知。完整检查均通过且确实执行过检查，用户确认提交修复结果后，可标记已修复（沿用ready_for_retest值）并记为AI自报通过，closedAt保持空；缺检查/失败不记为AI修复通过。
- 关闭入口不在脚本/REST/MCP中开放，服务端拒绝PAT关闭，包括以其他结论关闭和旧幂等请求。测试人员在平台人工复测后按原权限关闭或重开；AI结果不代表人工回归通过。
- 新REST写入提交及重放实时校验当前负责人，改派、跨项目、归档、失权拒绝。原PAT身份、键和参数恢复；只返回原快照，须回读当前状态。

## 契约与数据影响

新增POST `/api/developer/defects/query`、`/context`、`/state`、`/fix`，复用开发者JWT与既有缺陷服务；查询有界分页及最终资格重验。本人查询不接受projectId；state只允许in_progress/waiting_design；fix只接受fix_available/not_fixed及有界证据，fix_available必须有实际passed检查且全部passed。无关闭/重开端点。已修复表示开发修复完成而非测试验收通过；复用原ready_for_retest值，更改界面标签，不增加新状态或迁移。Controller/Zod导出并同步两端契约。

## 最小任务

1. REST与DTO、事务内负责人/重放保护及PAT关闭禁止，同步MCP描述。
2. 内置脚本四命令及校验/分页/恢复，更新Skill缺陷分支和旧MCP Skill关闭规则。
3. HTTP/专用MySQL与脚本桩测试，生成契约、构建与共享交付记录。

## 验证结果

- Server真实Fastify/专用 `krflow_test`：相关回归 `specflow-defects`、`defects`、`developer-access`、`developer-rest` 4文件38项通过；随后增加并发专项，最终 `corepack pnpm exec vitest run --config vitest.config.integration.ts test/specflow-defects.integration-spec.ts` 整文件7项通过。独立轮次不相加。覆盖跨项目本人分页、归档/跨域/改派/旧版本拒绝、只有实际passed检查才进入已修复、人工关闭与旧修复重放不干扰、MCP/PAT关闭禁止、晚期失败回滚、同键并发恢复及不同键竞争。
- 首轮读取发现无提交链接时latestFix被隐藏，改为存在报告时间/摘要也返回。并发专项真实复现RR旧快照下双提交产生重复状态历史；新增idempotency→defect当前锁读内的版本校验，保持原锁序，最终7项通过。不是生产并发/容量验收。
- `node --test scripts/specflow-client.test.mjs`：16项通过，含本人缺陷分页、关闭/伪造通过拒绝、原键原参修复恢复；`python3 scripts/specflow-login-pty.py`：2项合成凭据终端测试通过。
- Server单元20文件79项、Web工作台定向2文件16项分别通过。两端类型、受影响源码Lint/Prettier、Server构建/OpenAPI检查、Web生产构建/API检查通过；Web仍有既有大chunk提示。
- `PLAYWRIGHT_CHANNEL=chrome corepack pnpm exec playwright test e2e/copy-for-ai.spec.ts --workers=1`：最新一轮3项Chrome/Mock通过，1440/1280/1024核对已修复标签、无提交链接的检查摘要、人工关闭可选入口、只读复制及无横向溢出；已查看1024截图。浏览器Mock不替代真实后端持久化及人工回归验收。
- 两个修改Skill的quick_validate通过，生产构建的SpecFlow正文/内置脚本和旧开发Skill正文逐字节一致。改动文档链接、进度JSON与diff检查通过。

共享文档更新：本说明、缺陷原方案的当前修订、SpecFlow原方案、spec、state-review、design、api-contracts、delivery-status-sync和progress.json；Web接入说明/Server README同步。Controller/Zod生成两端OpenAPI及Web类型，不手改生成物，无依赖/表/迁移变化；根README既有用户修改保留。

本轮按此前Skill交付授权提交推送；未部署、重启运行服务或更新用户已安装Skill。真实宿主的九指令对话/自动选用/完整缺陷修复、真实项目人工浏览器回归、生产HTTPS/多副本/容量仍未验收。
