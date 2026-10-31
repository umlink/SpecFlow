# 全量 Controller 声明精简

## 目标与边界

按用户要求将任务试点规则推广到全部HTTP入口，复用REQ-001～REQ-017既有接口行为，重点回归AC-001/003/007/015/017/026/038/043/049/055/057/059/067及B-01/B-05/B-09/B-10，不新增业务功能。以当前122 paths/153 operations及独立MCP为基线，保留Service、权限、事务、幂等执行、Cookie/CSRF、资源授权与状态规则。原生MCP只有All/Public/RawResponse等必要声明，保持原样。

## 行为与验收

- 普通JSON/204统一ApiEndpoint，保留operationId、HTTP状态及所有描述/security元数据。顶层数组允许明确指定逐项serializer schema；AI生成仍保留独立202响应及reply动态状态。
- SSE、Excel、附件、HTML采用不启用序列化的ApiRawEndpoint合并文档与HTTP状态；保留原Body/Query、RawResponse、Public、CookieWrite、Header、Req/Res、guard配置与handler逻辑。
- 路径参数尽量使用原生Param对象schema与共享作用域；保留原UUID版本范围、大小写、Nil/Max规则，不能把原支持任意UUID的入口收紧为v7。既有dto.uuidSchema/feature/key等原schema直接复用；迭代关闭序号沿原ParseIntPipe，不借本轮改动数值转换语义。
- 新迁移的ParseUUIDPipe参数失败仍HTTP400，业务码按试点统一FIELD_VALIDATION(1005)，替代HTTP_ERROR(1018)，并提供字段错误。已使用schema的参数错误码不变。
- 所有幂等头使用一个小写idempotency-key文档项，与既有可见ASCII/1～64长度一致；不把文档声明当作运行时幂等执行。
- 全量契约逐操作比较：除上述路径约束补充/字段错误分类、幂等头去重之外，路径、operationId、请求/响应、状态、media type、headers、安全声明应一致。所有方法body及Service文件保持原实现。

## 契约与数据影响

由Controller/Zod导出server/openapi.json，同步web快照及生成类型。无新依赖或迁移，不变更前端UI；不自动提交推送。原任务试点历史证据保留，最终覆盖和检查单列。

## 最小任务

1. 扩展薄响应组合、补充参数schema复用，逐控制器迁移并清理无用导入。
2. 检查完整声明覆盖、UUID旧范围及顶层数组/动态202/Cookie/SSE/文件/HTML/MCP等特殊语义。
3. 生成契约、比较全部操作与handler body，运行HTTP及数据库回归和两端工程检查。
4. 更新共享规范、交付状态、progress与实际证据。

## 实现清单与兼容边界

- 推广29个Controller文件、144个REST操作，合计153个REST已使用组合声明：145个JSON/204入口及8个SSE/文件/HTML入口。任务Controller与MCP文件不重复修改，后者保留必要原生协议配置。
- 全部154条路由（含MCP）的统计：方法装饰器769→441，参数装饰器621→461，路径声明297→137。31个Controller文件内155个方法体、全部类声明、路由/保护装饰器、非路径参数声明与改造前一致；Service、Guard、事务和全局pipeline未改。
- 41个幂等操作均只导出一个小写头；新迁移的260个UUID参数对照原Nest pipe，共9,360次输入比较一致，包括版本/variant、大小写、Nil/Max与错误输入。
- 原生HTML handler原本显式`reply.code(200)`，本次让成功状态元数据也明确200；其业务处理、ticket、CSP/Origin保护及实际响应不变。
- 兼容变化仅为迁移后的非法UUID字段错误分类：HTTP400不变，业务码1018→1005，并返回字段错误。没有收紧通用UUID入口、改序号转换或改变Body/Query/Actor的传递。

可复现静态/运行时元数据核对：先在server执行`pnpm build`和`node dist/openapi-export.js`，同步web快照/生成类型，再从根目录运行`node .project-flow/evidence/controller-declarations-rollout-recheck.mjs`。该脚本对比已提交试点基线`b8f8274`，逐操作解析OpenAPI引用、校验保护声明/方法体/参数转发并加载编译后的真实路径schema；不连接数据库或外部云。[核对结果](../evidence/controller-declarations-rollout-recheck.json)。

## 验证结果（改造初轮，修复前）

执行环境为Node22.23.4/pnpm10.33.4，完整机器记录见[验证证据](../evidence/controller-declarations-rollout-validation.json)。

| 检查                                                                            | 实际结果                                                                                                                                             |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| server lint / typecheck / format:check / build，以及node dist/openapi-export.js | 通过                                                                                                                                                 |
| server单元测试                                                                  | 17文件68项通过，含3项UUID兼容检查                                                                                                                    |
| Fastify HTTP E2E                                                                | 5文件51项通过；新增7项含顶层数组、通用UUID、204、动态202、SSE、Excel；认证矩阵覆盖142个Bearer入口                                                    |
| 专用MySQL完整集成                                                               | 39文件：32通过、4失败、3跳过；313项通过、5失败、4跳过；耗时1332.29秒，**不记为全量通过**                                                             |
| 失败基线对照                                                                    | 隔离检出b8f8274，针对同五项执行：5项均以相同断言失败，另外51项过滤跳过；两轮独立，不累加。基线定向轮还报告1个Prisma engine未连接拒绝，不能作为通过轮 |
| Web api:generate / api:check / lint / typecheck / format:check / build          | 通过；保留原有大chunk警告                                                                                                                            |
| Web单元测试                                                                     | 39文件193项通过                                                                                                                                      |
| 静态/编译元数据                                                                 | 153操作除已记录的参数文档变化外语义一致，所有方法体/保护配置/非路径参数不变，260个UUID参数对照9,360次通过；两端快照相同                              |

既有失败逐项记录（改造初轮与旧提交一致；后续修复见下节）：

1. `ai-foundation.integration-spec.ts:726`仍匹配旧提示词片段“综合评估需求覆盖”，当前提示词已包含独立验收标准，文本不同。
2. `ai-revocation-regression.integration-spec.ts:365`的模型桩只返回drafts，缺少当前assessment/questions，得到502而非旧断言404/409；确认请求DTO字段本身齐全。
3. `audit-exports.integration-spec.ts:279`平台审计按固定action过滤，测试假设只有自己的一条；实际为3条。只读检查确认fixture清理后仍有2条旧平台记录，未删除共享测试数据。
4. 同文件478行，保留期批处理假设最早1000条均属本轮fixture，实际本轮1001条尚在；只读检查确认清理后仍有2002条1971年前的旧审计记录。事务按原测试回滚。
5. `insights.integration-spec.ts:341`只占用一个重查询名额就期待429；当前原实现上限为全局6、每组织3，实际200。该实现与基线相同。

跳过项为两项原生MCP宿主烟测、搜索性能探针及容量基线，需要各自显式开关/环境；本轮未将其计为通过。数据库集成使用真实身份/Service/事务与专用测试库，模型/存储边界仍按测试桩处理。HTTP声明专项中的身份与业务结果为桩，不能替代真实授权/持久化证明。

无前端UI改动，未重跑浏览器视觉验收；无新增依赖、迁移、云调用、提交、推送或部署。声明减少不能推导生产延迟、多副本、真实云或容量验收通过。

## 后续：修复五项既有回归失败

用户已授权修复上节五项失败。沿用同一REQ/AC及B-01/B-05/B-09/B-10，先修正测试输入、断言和数据隔离，保留有效拒绝路径；若有效测试仍失败再修正实际实现，不放宽状态/权限或容量规则以迁就测试。

- 提示词断言匹配当前独立验收标准模板，验证未使用中途编辑的新模板；所有失败路径也等待挂起调用收尾。
- 撤权模型桩补齐assessment/questions及来源引用，并经当前输出schema检查；保留删除、费用、源信息清理和三类重放拒绝断言。
- 平台审计过滤本轮独有actorId；保留期批处理按固定截止时间核对全局过期行恰好减少1000、近期记录保留、续页及事务回滚。保留共享测试库原有数据。
- 准入测试占满每组织3/全局6名额，验证HTTP及函数429拒绝，并用finally释放全部挂起查询后验证失败释放和正常请求。

本次只修改四个测试文件，无业务代码、契约、依赖或迁移变化。32份server/src指纹与改造交付时一致，未通过放宽原业务规则使测试通过。

修复验证（独立轮次不累加）：原五项定向5通过、51过滤跳过；四个相关集成文件完整56项通过，耗时247.7秒，两轮均无未处理拒绝。四文件覆盖提示词冻结/能力启停、源删除后的晚到结果及创建/生成/确认重放、审计权限/保留期/Excel流、准入容量/释放与指标查询。

后端lint、typecheck、format:check、build、17文件68项单元及5文件51项HTTP测试通过，git diff --check通过。[修复证据](../evidence/controller-regression-repair-validation.json)。

上节39文件全量结果保留为修复前历史；本轮聚焦四个修改文件，未重跑其余35个集成文件，不将历史313项与本轮56项合计为新的全量通过。无前端/契约改动，未重跑Web或浏览器；模型仍为桩，不代表真实云/生产验收。共享旧审计数据保留，未自动提交、推送或部署。
