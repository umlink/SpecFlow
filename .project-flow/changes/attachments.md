# 附件、稳定引用与七牛边界（BE-07）

## 目标与边界

实现 REQ-010/015、B-08/B-09/B-10、AC-027/053/055/056/074/088/089/090/102 与 ST-32。以已验收的身份、实时 Access、组织/项目撤权和 Jobs 核心为依赖；不依赖尚未完成的文档 HTTP，不增加任务中心或云账号管理。

仅使用部署级七牛私有 Bucket。七牛官方 SDK 7.15.2 薄适配与业务授权分开；没有配置时文件能力返回 503，文本业务继续运行。未提供真实七牛凭据，不能将存储桩验证视作真实云联调。

## 行为与验收

- 实际接收字节上限 20×1024×1024；multipart 仅一个 `file`。流式写入权限 0600 的独立临时目录，计算 SHA256，不使用 `toBuffer`。每实例最多同时 2 上传/每租户 1 上传，4 内容读取/每租户 2 读取；超限 429。正常、异常、取消均清理临时目录；启动清理超过 1 小时的本应用遗留目录。
- 上传/接收预算 30 秒，检测预算 5 秒，SDK 单次 RPC 20 秒，内容取流空闲超时 30 秒；容量在实际外部调用结束后才释放。上传使用 SDK 非自动重试的 `putStream`；删除使用其公开签名 RPC 单次请求，由数据库任务重试，避免 SDK 管理端隐藏的域名重试超出租约。
- 白名单四类图片、PDF、Office 新旧格式、UTF-8 TXT/MD/CSV。二进制签名与扩展名/声明匹配；图片检查头尾结构与声明尺寸：单边 ≤16384、总像素 ≤4000万，PNG IHDR、GIF logical screen、JPEG SOF、WebP VP8/VP8L/VP8X 均有界读取，不解码整图。PDF 检查 EOF。Office ZIP 扫描 ≤4096 条、声明解压总计 ≤80MiB，仅解压 ≤256KiB Content Types 元数据并核对对应主文档；禁止宏/加密/危险条目。旧 Office 检查 CFB/FAT/目录/流类型及实际文档流前缀，扫描与缓冲有界；不把任意 ZIP/CFB 仅凭文件名放行。类型检测不声称病毒扫描或完整 Office/PDF 渲染验证。
- 上云前事务建立不可读 temp 意图和原 24 小时到期补偿任务。云成功只允许仍 temp、未完成且未过期的意图标记已上传；项目归档/组织停用/上传人撤权同事务删除 temp，由对应模块执行。恢复不复活旧意图；迟到成功返回 409 UPLOAD_INVALIDATED，重新激活同 Key 删除任务。提前发现对象不存在不能结束未完成上传的到期补偿。
- temp 仅上传人且保护期内可读；正式附件要求仍有同项目真实来源文档的有效引用。读取在七牛取流前、返回第一字节前再验当前权限/状态；已开始传送的内容无法撤回。响应通过应用流代理、`private, no-store`、`nosniff`，不返回存储 Key/签名 URL/302；普通文件强制下载，仅四类图片可 inline。
- Markdown AST 解析实际 image/imageReference 与定义，代码块/代码字面量不生成引用。只接受 `aiflow-attachment:<UUIDv7>` 图片引用；正文与 mount/inline 差异、版本由文档调用者放同一事务。跨项目/租户绑定拒绝；正文 inline 限图片；临时过期、已删除、未完成上传都不能绑定。
- 逻辑删除先拒读，再持久化重试清理。上传人或 PM 可删除无引用对象；有引用返回 409，inline 须编辑正文移除。普通 mount 解绑只删除当前引用，校验/递增所属文档版本；文档删除只移除本来源引用，有其他文档引用时保留对象。物理删除幂等，最终 cleanedAt 提交受 JobsService 当前 runToken/租约 CAS 保护。

## 契约与数据影响

不修改 schema/历史迁移。实现 API §10 与 §5：

| 路由                                           | 输入 / 响应                                                                                                    |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| POST `P/attachments`                           | multipart 单 `file` →201 Attachment                                                                            |
| GET `P/attachments`                            | `documentType=requirement/task/iteration/comment,documentId` →`{items: AttachmentReference[]}`；来源不存在 404 |
| GET `P/attachments/:id/content`                | 鉴权流，图片 inline、其他 attachment                                                                           |
| DELETE `P/attachments/:id`                     | 无引用、可写且上传人/PM →204                                                                                   |
| DELETE `P/attachment-references/:id?version=N` | mount 当前文档版本 →204                                                                                        |

Attachment 显式字段：`id, originalName, mimeType, sizeBytes, uploaderId, status(temp/active), expiresAt(nullable), createdAt, contentPath, stableReference`。AttachmentReference 另含 `referenceId, referenceType(mount/inline)`；不暴露 storageKey、sha256 或供应商地址。文档每类最多 100 mount 与 100 独立 inline，列表上界 201（正常最多200）。

跨模块公开方法保持明确事务上下文，不反向依赖文档模块：

```ts
type AttachmentDocument = {
  tenantId: string; projectId: string;
  documentType: 'requirement' | 'task' | 'iteration' | 'comment';
  documentId: string;
};
syncReferences(tx, actor, document, { mountIds: readonly string[], markdown: string }): Promise<void>;
removeDocumentReferences(tx, actor, document): Promise<void>;
```

调用方先实时授权并锁真实文档，再调用同步/删除方法，随后提交正文/版本；服务再次验同项目来源。评论删除者权限由调用方负责（PM 可删他人但不可编辑），同步/普通解绑只允许作者编辑，迭代编辑要求 PM。按 UUID 排序集合锁附件，批量校验有效来源与状态，仅增删引用差异、仅将 temp 更新为 active；已有 active 的首次 activatedAt 与 updatedAt 保持不变。移除引用后批量判定孤立与建立删除补偿任务。附件状态与引用使用锁定当前读，避免 MySQL REPEATABLE READ 旧快照恢复已失效对象。

清理 handler 在 AttachmentsModule 初始化时注册现有 JobsScheduler；没有新增 worker 框架。`attachment_temp_cleanup` 保留原到期补偿；`attachment_delete_retry` 固定 dedupe Key，迟到上云可重新置 pending 并使旧 worker CAS 失效。无配置/删除失败保留失败记录，不能假报已清理。

## 最小任务

1. SDK 存储边界、有限流接收/文件检测、临时意图与云后条件提交。
2. 真实来源文档授权、受保护取流、引用同步/解绑/逻辑删除。
3. Jobs 原到期与删除重试 handler；真实 Fastify/MySQL 配合仅替换 StorageProvider 的故障/并发验证。
4. 根集成 AppModule、环境与 multipart，统一导出 OpenAPI 和前端类型（由主开发任务负责）。文档 HTTP 落地后执行正文/评论/迭代联动回归。

## 验证结果

- 首轮真实 Fastify/MySQL：9/9 通过（36.56秒），实际 20MiB/超1byte、伪装文件、流代理、临时权限、引用隔离/解绑版本/正文回滚、物理删除失败重试、到期与保存竞争、归档/提前清理/恢复/迟到成功、云失败补偿与来源消失拒读。
- 全局 `pnpm typecheck` 与附件/存储/测试定向 ESLint：通过。
- 最后补充 Office 容器、成员撤权、文档删除保留其他引用及清理 runToken CAS 的真实回归：12/12 通过（50.36秒）。增加接收超时与提前未完成任务按原期限保留后，已重新运行同套回归。
- `pnpm build`、附件/存储/测试/本说明定向 Prettier、`git diff --check`：通过。
- 真实七牛联调未执行：缺部署级私有 Bucket/AK/SK/域名。磁盘/上传资源数字为初始保护参数，尚无生产容量或跨副本云压测证据。

### 2026-10-29：R04 批量引用与图片尺寸修复

关联外部复查 `backend-review-recheck.md` 的 R04 与原 REQ-010/015、AC-088/089/090/102；保留原复查作为历史证据。100 个已激活 mount 保存由逐附件查询/重写改为集合锁、一次有效来源校验和差异写入；删除补偿批量入队，不改变公开接口或引入新缓存/表。

- 真实 MySQL 专用 query-event 计数：100 个 active mount、完整 Access/父文档锁/引用同步/父文档 version 写入共 22 条 SQL，1397ms，在原 5 秒事务预算内完成；引用 ID、首次 activatedAt 与 updatedAt 完全不变。
- 图片检测新增 3 项单元验证：四类真实单像素文件、四类超尺寸拒绝、WebP lossless/extended canvas，全部通过。仅限制头部声明的像素预算，不声称完整解码或动画总帧内存保证。
- `pnpm test:integration test/attachments.integration-spec.ts test/comments.integration-spec.ts --reporter=json --outputFile=../.project-flow/evidence/attachment-reference-batch-results.json`：26/26 通过（附件 16、评论 10），含 100 个 temp 激活、批量过期完整回滚、绑定与删除竞争、跨项目、原有迟到上传/原到期补偿/旧 RR 来源引用保护。
- 全局 `pnpm typecheck`、附件/测试/性能脚本定向 ESLint、`pnpm build` 通过。原真实七牛联调限制仍保留。
