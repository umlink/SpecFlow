# 开发者 REST 接口索引

流程已链接目标接口时跳过本页。按[请求构造](../request-building.md)填模板，按[通用协议](../protocol.md)处理响应与恢复。查询也是 POST，重试取决于操作性质。

## 认证

[兑换开发者会话](exchange-token.md)

## 只读

[核对本人和组织](get-context.md)、[查询本人有权项目](list-projects.md)、[同步项目 AI 编程规则](get-project-coding-rules.md)、[查询项目可选迭代](list-iterations.md)、[查询项目需求](list-requirements.md)、[按需同步需求](sync-requirement.md)、[读取需求、PRD 和关联任务](get-requirement.md)、[查询需求业务模块](list-business-modules.md)、[读取任务上下文](get-task.md)、[查询本人项目任务](list-my-tasks.md)、[按对象读取评论](list-comments.md)、[按对象读取状态历史](list-status-history.md)、[跨项目查询本人待处理缺陷](list-my-defects.md)、[读取缺陷上下文](get-defect.md)、[读取任务独立技术方案](get-technical-plan.md)、[查询测试用例](query-test-cases.md)、[读取测试用例](get-test-case.md)、[读取需求来源清单](get-source-snapshot.md)、[分页读取需求变更](list-source-changes.md)、[读取指定资料静态文本](read-resource-text.md)、[查询本人当天工时](query-time-report-day.md)

## 幂等业务写入

[创建草案需求](create-requirement.md)、[更新已有需求字段](update-requirement.md)、[确认后批量保存业务模块](add-business-modules.md)、[挂载已上传的需求资料](attach-resource.md)、[替换已有需求资料](replace-resource.md)、[更新本人缺陷处理状态](update-defect-state.md)、[报告缺陷修复与检查证据](report-defect-fix.md)、[批量导入增量任务](import-tasks.md)、[更新选定本人任务状态](update-task-state.md)、[保存本人任务技术方案](save-technical-plan.md)、[确认后完成本人任务](complete-task.md)、[确认后创建测试用例](create-test-case.md)、[确认后更新测试用例](update-test-case.md)、[简短回写执行结果](execute-test-case.md)、[回写冒烟结论](record-test-case-smoke.md)、[确认后永久删除用例](delete-test-case.md)、[确认后停用测试用例](retire-test-case.md)、[确认后恢复测试用例](restore-test-case.md)、[独立新建本人任务](create-task.md)、[独立新建本人缺陷](create-defect.md)、[提交本人当天工时](submit-time-report.md)

## 非幂等文件上传

[上传需求 PRD 或交互稿](upload-resource.md)

## 非幂等版本写入

[更新本人任务字段](update-task.md)、[更新本人缺陷字段](update-defect.md)、[确认后重命名业务模块](update-business-module.md)

## 只读文件

[下载指定 PRD 或原交互稿](download-resource.md)
