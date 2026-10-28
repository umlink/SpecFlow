# BE-24 v1接口全集与契约核对

## 目标与边界

逐项比较API§2～10、生成server/openapi.json和TypeScript Controller元数据，覆盖v1方法/路径、operationId、JWT-public、Cookie/CSRF、204/202、CSV/内容流、幂等header和分页摘要。不将静态契约等同全部AC或运行验收，不加入v1.1 MCP占位接口。

## 行为与验收

发现并修复成员/邀请历史全量数组：默认20/最高100、offset页、同事务同过滤精确total及稳定唯一次序。发现迭代列表goalMd正文预取，由根任务去除列表正文并保留详情/写响应。发现Cookie写缺CSRF/Origin声明，由根任务补六操作header、refresh Cookie方案和logout缺Cookie的可选语义。CSV类级ApiProduces误将错误标text/csv，移除冗余装饰器后成功200仍为CSV，错误明确Problem Details。

## 契约与数据影响

API文档r6保留r5历史，明确通用幂等和version的适用对象与例外：一次性邀请/恢复链接只存哈希，不建立明文秘密响应缓存；资格、通知与附件通过各自当前行/令牌/状态或所属文档版本保护。补my-time7自然日、CSV活数据分批/5MiB和无估算偏差不适用。无新表/迁移。README与根/server AGENTS只更新当前阶段事实，保留UI、Docker、真实云、恢复/容量验收限制。

## 最小任务

文档方法路径展开 → TS AST核对128操作的Public与Headers参数 → 响应/分页/媒体类型/状态检查 → 修复实际差异并真实回归 → 更新生成快照后的指纹清单。

## 验证结果

workspace真实Fastify/MySQL10项通过（26.3s）：新增105成员/105邀请历史验证默认页/末页、筛选total、越界空页、最高100、敏感字段不泄露及无管理权拒绝。CSV新增Swagger媒体契约针对性测试1项通过（4.7s），验证三条CSV成功与错误不同媒体类型。相关模块/测试ESLint、全量typecheck、Prettier及git diff --check通过。

最终静态对比的数量、源文件SHA-256、逐操作来源行、状态/媒体/参数及未解决项记录于[接口清单](../evidence/api-inventory.json)。根任务统一导出/同步前端生成类型；性能验证由独立任务记录。本说明不声称浏览器、真实七牛/模型、Docker/MySQL8.4、多副本或恢复演练通过。
