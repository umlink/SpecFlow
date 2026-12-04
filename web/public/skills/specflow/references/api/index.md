# 开发者 REST 接口索引

全部使用可信 origin，POST；除兑换外使用开发者 accessToken。先读 [通用协议](../protocol.md)。查询虽为 POST 仍是只读语义；上传非幂等，业务写入的恢复条件分别见接口文件。

组装请求直接使用各文件顶部唯一的固定请求模板与来源映射，按 [填值规则](../request-building.md) 一次替换原生值。当前会话选定宿主 HTTP、curl 或 PowerShell 后复用；只读当前接口及实际平台分支，不逐次重新设计调用命令。

| 接口                                                | 路径                                                  | 性质           |
| --------------------------------------------------- | ----------------------------------------------------- | -------------- |
| [兑换开发者会话](exchange-token.md)                 | `/api/developer/token`                                | 认证           |
| [核对本人和组织](get-context.md)                    | `/api/developer/context`                              | 只读           |
| [查询本人有权项目](list-projects.md)                | `/api/developer/projects/query`                       | 只读           |
| [同步项目 AI 编程规则](get-project-coding-rules.md) | `/api/developer/projects/coding-rules/query`          | 只读           |
| [查询项目可选迭代](list-iterations.md)              | `/api/developer/iterations/query`                     | 只读           |
| [查询项目需求](list-requirements.md)                | `/api/developer/requirements/query`                   | 只读           |
| [读取需求、PRD 和关联任务](get-requirement.md)      | `/api/developer/requirements/context`                 | 只读           |
| [创建草案需求](create-requirement.md)               | `/api/developer/requirements`                         | 幂等业务写入   |
| [更新已有需求字段](update-requirement.md)           | `/api/developer/requirements/update`                  | 幂等业务写入   |
| [查询需求业务模块](list-business-modules.md)        | `/api/developer/requirements/business-modules/query`  | 只读           |
| [确认后批量保存业务模块](add-business-modules.md)   | `/api/developer/requirements/business-modules`        | 幂等业务写入   |
| [挂载已上传的需求资料](attach-resource.md)          | `/api/developer/requirements/resources`               | 幂等业务写入   |
| [替换已有需求资料](replace-resource.md)             | `/api/developer/requirements/resources/replace`       | 幂等业务写入   |
| [上传需求 PRD 或 HTML/ZIP 资料](upload-resource.md) | `/api/developer/requirements/resource-uploads`        | 非幂等文件上传 |
| [读取任务上下文](get-task.md)                       | `/api/developer/tasks/context`                        | 只读           |
| [查询本人项目任务](list-my-tasks.md)                | `/api/developer/tasks/query`                          | 只读           |
| [按对象读取评论](list-comments.md)                  | `/api/developer/comments/query`                       | 只读           |
| [按对象读取状态历史](list-status-history.md)        | `/api/developer/status-history/query`                 | 只读           |
| [跨项目查询本人待处理缺陷](list-my-defects.md)      | `/api/developer/defects/query`                        | 只读           |
| [读取缺陷上下文](get-defect.md)                     | `/api/developer/defects/context`                      | 只读           |
| [更新本人缺陷处理状态](update-defect-state.md)      | `/api/developer/defects/state`                        | 幂等业务写入   |
| [报告缺陷修复与检查证据](report-defect-fix.md)      | `/api/developer/defects/fix`                          | 幂等业务写入   |
| [确认后批量导入增量任务](import-tasks.md)           | `/api/developer/requirements/tasks`                   | 幂等业务写入   |
| [更新选定本人任务状态](update-task-state.md)        | `/api/developer/tasks/state`                          | 幂等业务写入   |
| [读取任务独立技术方案](get-technical-plan.md)       | `/api/developer/tasks/technical-plan/query`           | 只读           |
| [保存本人任务技术方案](save-technical-plan.md)      | `/api/developer/tasks/technical-plan`                 | 幂等业务写入   |
| [确认后完成本人任务](complete-task.md)              | `/api/developer/tasks/complete`                       | 幂等业务写入   |
| [查询测试用例](query-test-cases.md)                 | `/api/developer/test-cases/query`                     | 只读           |
| [读取测试用例](get-test-case.md)                    | `/api/developer/test-cases/context`                   | 只读           |
| [确认后创建测试用例](create-test-case.md)           | `/api/developer/test-cases`                           | 幂等业务写入   |
| [确认后更新测试用例](update-test-case.md)           | `/api/developer/test-cases/update`                    | 幂等业务写入   |
| [简短回写执行结果](execute-test-case.md)            | `/api/developer/test-cases/execution-status`          | 幂等业务写入   |
| [回写冒烟结论](record-test-case-smoke.md)           | `/api/developer/test-cases/smoke-status`              | 幂等业务写入   |
| [确认后永久删除用例](delete-test-case.md)           | `/api/developer/test-cases/delete`                    | 幂等业务写入   |
| [确认后停用测试用例](retire-test-case.md)           | `/api/developer/test-cases/retire`                    | 幂等业务写入   |
| [确认后恢复测试用例](restore-test-case.md)          | `/api/developer/test-cases/restore`                   | 幂等业务写入   |
| [独立新建本人任务](create-task.md)                  | `/api/developer/tasks`                                | 幂等业务写入   |
| [更新本人任务字段](update-task.md)                  | `/api/developer/tasks/update`                         | 非幂等版本写入 |
| [独立新建本人缺陷](create-defect.md)                | `/api/developer/defects`                              | 幂等业务写入   |
| [更新本人缺陷字段](update-defect.md)                | `/api/developer/defects/update`                       | 非幂等版本写入 |
| [确认后重命名业务模块](update-business-module.md)   | `/api/developer/requirements/business-modules/update` | 非幂等版本写入 |
| [读取需求来源清单](get-source-snapshot.md)          | `/api/developer/requirements/sources/query`           | 只读           |
| [分页读取需求变更](list-source-changes.md)          | `/api/developer/requirements/changes/query`           | 只读           |
| [读取指定资料静态文本](read-resource-text.md)       | `/api/developer/requirements/resources/text`          | 只读           |
| [下载指定 PRD 或原 HTML/ZIP](download-resource.md)  | `/api/developer/requirements/resources/download`      | 只读文件       |
| [查询本人当天工时](query-time-report-day.md)        | `/api/developer/timesheets/day/query`                 | 只读           |
| [提交本人当天工时](submit-time-report.md)           | `/api/developer/timesheets/day/submit`                | 幂等业务写入   |

本目录与现有 Controller/Zod/OpenAPI 核对。字段表未表达的跨字段、字节、真实来源及权限条件写在各接口调用前/后续规则中；JSON Schema 不替代业务校验。修改契约时同步更新对应文件及其末尾指纹，不能只修改指纹跳过内容核对。

契约指纹计算：默认取导出 OpenAPI 中该 operation，与大写 `method`、完整 `path` 组成 `{method,path,operation}`；JSON 对象键递归排序，UTF-8、不转义 Unicode、无多余空白，计算 SHA256。显式标有 `hash-input: sorted operation JSON` 的旧文件只对 operation 对象按相同排序编码计算，按其标记核对。指纹只用于核对接口快照，不替代上面的业务规则校验。
