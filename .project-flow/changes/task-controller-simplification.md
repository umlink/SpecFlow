# 任务 Controller 声明精简与契约去重

## 目标与边界

关联 REQ-004/AC-009、AC-010、AC-011 及 B-01/B-05/B-09/B-10。以 TasksController 和 TaskCommandsController 的9个接口为试点，减少重复声明并使校验、HTTP状态与文档一致。只增加薄组合装饰器和参数schema，不改 Service、SQL、权限、事务、幂等执行或固定状态表。无新依赖和迁移，不自动提交推送。

## 行为与验收

- ApiEndpoint 同时声明 operationId、HttpCode、ApiResponse 与 SerializeOptions；200/201携带schema，204不配置输出schema，不能意外套成功外壳。只用于普通JSON/204，不应用到SSE、文件或原生reply接口。
- Body/Query、CurrentActor及类级认证/标签/错误声明保留；不增加重复全局Guard/Pipe/Interceptor，不把事务内资格检查移出Service。
- 两份原生Param schema分别验证组织/项目、组织/项目/任务ID；继续只接受大小写均可的UUID v7。非法路径返回HTTP400，业务码明确统一为FIELD_VALIDATION(1005)，由现有全局异常工厂产生字段错误；原ParseUUIDPipe路径错误为HTTP_ERROR(1018)，本次仅此错误分类变化。
- 5个任务幂等接口只导出一个小写idempotency-key请求头，长度和字符范围与现有服务端约束一致；运行时仍从Headers读取，真实幂等仍在原事务内。
- OpenAPI只将同一个problemSchema通过现有Standard Schema转换钩子导出为共享Problem组件，所有错误响应仍保留状态、media type、描述及Retry-After等响应头。不新增全局认证默认、不删除错误状态，不更改成功外壳、公开入口、Cookie刷新、Excel和SSE协议。

## 契约与数据影响

路径/operationId/数量、成功对象和实际HTTP状态保持；任务路径schema增加真实UUID v7约束，任务幂等头删除大小写重复项；错误响应通过$ref复用原Zod定义。两端OpenAPI和前端类型通过命令同步，无前端业务/UI修改。比较时解析本地$ref后确认所有旧成功/错误schema语义一致，仅上述参数声明和非法UUID错误分类变化。

## 最小任务

1. 实现ApiEndpoint、ApiIdempotencyHeader及两份参数schema，迁移任务9接口。
2. 通过Swagger标准转换钩子复用Problem，导出及生成两端契约。
3. 用Fastify HTTP验证新组合声明的真实状态/输入校验/输出拒绝，专用MySQL回归任务及状态命令，检查兼容差异与文档体积。
4. 运行两端相符质量检查，更新共享API规范、工程规范、交付状态和进度。

## 验证结果

本轮以pnpm10.33.4执行真实脚本，机器可读结果见[证据](../evidence/task-controller-simplification-validation.json)。

| 检查                                                                             | 实际结果                                                                                                                                                                                    |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| server `lint` / `typecheck` / `format:check` / `build` / `openapi:export`        | 通过                                                                                                                                                                                        |
| server `test`                                                                    | 全量16文件65项通过                                                                                                                                                                          |
| server `test:e2e`                                                                | 全量4文件44项通过；新增专项8项使用真实Controller/全局Guard/Pipe/Serializer/Filter/Fastify，身份查询和业务服务为桩，不冒充真实权限/持久化                                                    |
| 专用MySQL `tasks.integration-spec.ts` + `work-item-commands.integration-spec.ts` | 2文件18项通过，真实身份/业务Service/数据库；覆盖任务读写、状态、归档/资格拒绝、版本冲突、幂等及删除                                                                                         |
| web `lint` / `typecheck` / `format:check` / `build` / `api:check`                | 通过；只更新生成契约及类型，无前端业务/UI修改；原大chunk警告保留                                                                                                                            |
| web `test`                                                                       | 全量39文件193项通过；各轮独立、不累加                                                                                                                                                       |
| 源码统计                                                                         | 任务9接口不变；方法装饰器44→23，参数装饰器47→31，路径参数入口25→9                                                                                                                           |
| 契约全量比较                                                                     | 保留122 paths/153 operations；展开本地$ref后逐操作比较，仅9个任务路径schema补UUID约束、5个幂等头声明大小写去重及补字符约束，其他参数、成功/错误schema、状态、认证、请求体、描述和响应头一致 |
| 静态体积                                                                         | OpenAPI 5758957→1665000字节，减少71.09%；1804处错误schema改为引用同一原始Zod定义，不声称请求延迟或吞吐收益                                                                                  |

HTTP专项明确验证：匿名请求先401而不是参数400；非法/UUIDv4路径400/1005且不调用Service；有效大写UUIDv7仍通过校验；Body/Query拒绝未知字段及正常转换；创建201、状态命令200、删除空204；非法成功输出仍500且不泄露额外字段。路径错误从1018到1005为本轮有意统一，业务错误/其他未迁移Controller不变。

根共享API规范、交付状态、progress及server工程规范同步；原业务Service与全局运行时增强器文件保持HEAD内容。未新增依赖、迁移、云调用、部署或提交推送；无UI变更，未做新浏览器视觉检查。其余Controller不批量迁移，类级认证/错误状态清单和operationId生成策略保留；生产容量与外部联调仍沿交付清单单列。
