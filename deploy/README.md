# 运行与恢复

Compose提供MySQL8.4、一次性迁移、两个Nest副本和托管SPA的Nginx。此交付不执行生产发布。本机Docker CLI可用但daemon未运行，镜像构建、双副本/TLS真实流量与MySQL8.4尚未执行；已运行当前CynosDB8.0.30的HTTP/数据库验证及Compose静态检查。

## 配置与启动

```sh
cp deploy/.env.example deploy/.env
# 编辑deploy/.env，设置独立随机凭据、HTTPS origin；密码URL保留字符须编码
# 将可信证书与私钥放deploy/certs/fullchain.pem及privkey.pem（已忽略）
docker compose --env-file deploy/.env -f deploy/compose.yaml config --quiet
docker compose --env-file deploy/.env -f deploy/compose.yaml up --build -d
```

只开放Nginx HTTPS端口；默认443，改端口须同步APP_ORIGIN。MySQL和server不映射宿主机端口。`migrate`在数据库健康后单次执行并成功退出，副本才启动；每次新发布应重新执行迁移服务，不让各副本竞争迁移。已有volume不重跑数据库初始化脚本；升级旧部署时另用迁移账号核对运行用户仅有SELECT/INSERT/UPDATE/DELETE。

Node镜像沿固定22.23.4基线，pnpm10.33.4；server运行镜像去除开发依赖，迁移镜像保留CLI，生产以node用户运行。MySQL卷持久化，上传仅使用有界临时目录，不使用附件共享卷；七牛对象是独立持久化边界。

每个服务副本的 `/tmp` tmpfs 为 256MiB，用于最多 8 份、每份 20MiB 的上传暂存并保留余量；tmpfs 消耗宿主内存，两个副本须合并计入内存预算。Web 镜像内含 `api-proxy.inc`，Compose 挂载仅用于覆盖。Nginx 1.28 upstream 使用 shared zone、Docker DNS `127.0.0.11` 和 `resolve`，后端容器 IP 改变后自动更新；非 Docker 部署须替换为对应可信 DNS。

普通 API 保持 15 秒代理/30 秒客户端预算。预览转发保留 Host 端口，非默认 HTTPS 端口需同时配置精确的 APP_ORIGIN/REQUIREMENT_PREVIEW_ORIGIN。仅配置修改不代表完成容器换 IP、并发暂存或真实 TLS 验收。

专用backend网段172.30.42.0/24，动态地址池172.30.42.128/25，Nginx静态172.30.42.2。Fastify仅信任`["172.30.42.2/32"]`；Nginx覆盖X-Forwarded-For为真实对端地址，不追加客户端伪造头。换网段时同步Compose与信任配置并重新验证来源IP。数据库每副本池10，总连接至少预留两个池及迁移/运维余量。

`/api`与`/api/*`只代理后端，不回SPA；其他路由history fallback。请求体21MiB，普通API读取15秒，迭代关闭仍受服务端更短预算。Nginx流式代理不缓冲CSV/附件，未设置对非幂等命令的代理重试。认证Cookie仅HTTPS，公共APP_ORIGIN必须与浏览器地址完全一致。

## 平台和演示初始化

平台命令复用已有一次性初始化/人工核验恢复流程；凭据通过环境文件或秘密管理注入，不写在命令参数或终端历史中。

```sh
# 使用只含必要临时初始化变量的本机文件（不得提交），容器仍连接同一部署DB
docker compose --env-file deploy/.env -f deploy/compose.yaml run --rm --env-from-file deploy/platform-init.env server1 node scripts/platform-admin.mjs init
# 可选演示：另一个私密文件提供DEMO_OWNER_PASSWORD（至少12字符）
docker compose --env-file deploy/.env -f deploy/compose.yaml run --rm --env-from-file deploy/demo.env server1 node scripts/seed-demo.mjs
```

Compose版本若不支持`run --env-from-file`，用临时override文件的service.env_file传入同样变量，完成后删除该文件；不要将密码插值到日志或提交示例。演示初始化保留既有密码/角色/状态/内容，不依赖七牛；固定标识冲突直接失败。

## 七牛与交互稿预览

需求交互稿预览由 `REQUIREMENT_PREVIEW_ORIGIN` 控制。它可以直接等于 `APP_ORIGIN`（同源预览，无需额外域名与证书），也可以配置独立 HTTPS 来源：此时让该域名指向同一 Nginx，并提供 `deploy/certs/preview-fullchain.pem` 和 `preview-privkey.pem`。Compose 将同一个值传给两个服务副本与 Nginx；Nginx 仅在两者不同时生成预览虚拟主机（同源时复用主站虚拟主机，避免 server_name 冲突），主站始终按该值生成 CSP 的 `frame-src` / `form-action` 许可。渲染入口 `/api/requirement-preview/render` 在主站上单独代理并覆盖继承的 `X-Frame-Options` / `frame-ancestors`，帧限制由服务端下发的 CSP 决定。留空时不启用预览，页面提示不可用。Nginx 配置模板生成到可写的 `/var/run`，原生 nginx 命令应使用 `-c /var/run/nginx.conf`。非 Compose 部署参考 `nginx/requirement-preview.conf.example` 并同步主站 CSP。此配置交付不等于已完成真实域名、证书、云存储或双副本验收。

基础Compose完全省略可选Key。启用时在私密环境文件中填齐配置，并加入对应override；所有副本共享七牛私有Bucket与相应配置。

```sh
docker compose --env-file deploy/.env -f deploy/compose.yaml -f deploy/compose.qiniu.yaml up --build -d
```

平台不再配置模型。宿主模型与凭据由外部编码助手管理，不传给平台。七牛AK/SK、私有域名、区域及Bucket均只在服务端。ready不测试外部连通性；七牛真实上传读取另做诊断，不能用ready代替云联调。

## 探针与停止

```sh
curl --fail https://your-host/api/health/live
curl --fail https://your-host/api/health/ready
docker compose --env-file deploy/.env -f deploy/compose.yaml stop
```

live不依赖外部系统；ready成功只表示MySQL可查询，不证明七牛或完整业务正常。SIGTERM先停止领取job、停止新HTTP并等待在途，随后关闭应用/DB，固定15秒退出预算；Compose给20秒。超预算不能承诺在途请求完成，业务重试遵循原幂等和版本规则。滚动发布需先从入口摘流再停止单副本，保留另一个健康副本；实际摘流、长请求和任务竞争仍需双副本环境验收。

## 数据库、对象清单与恢复

数据库、七牛对象、部署密钥分别备份。ZIP 交互稿的原包和 prototype_bundle_json 所列静态对象均须备份，不只复制主 storage_key。以下是运行步骤，尚未完成真实恢复演练，RPO≤24h/RTO≤4h不能据此宣称已达到。

1. 用独立备份身份和受限客户端配置文件运行MySQL8.4工具，导出一致性数据及迁移记录；将输出写到加密备份位置，记录时间、schema版本、行数和SHA-256。

   ```sh
   mysqldump --defaults-extra-file=/secure/backup-client.cnf --single-transaction --routines --triggers --set-gtid-purged=OFF krflow > /secure/backups/krflow.sql
   shasum -a 256 /secure/backups/krflow.sql
   ```

2. 从同份数据库备份恢复到隔离库后生成对象清单，避免活库与dump不一致。保留storageKey、状态、大小、租户/项目、引用；不把七牛签名URL当稳定备份。下面查询可由受限mysql客户端导出TSV/JSONL，再与七牛对象列表逐Key核对。

   ```sql
   SELECT id,tenant_id,project_id,storage_key,status,size_bytes,created_at
   FROM attachments ORDER BY id;
   SELECT a.id,a.tenant_id,a.project_id,f.storage_key,f.size_bytes,f.sha256
   FROM attachments a CROSS JOIN JSON_TABLE(a.prototype_bundle_json, '$.files[*]' COLUMNS (
     storage_key VARCHAR(500) PATH '$.key',size_bytes BIGINT PATH '$.size',sha256 CHAR(64) PATH '$.sha256'
   )) f ORDER BY a.id,f.storage_key;
   SELECT attachment_id,tenant_id,project_id,document_type,document_id
   FROM attachment_references ORDER BY attachment_id,document_type,document_id;
   ```

3. 使用七牛受限备份身份将清单对象复制到独立备份空间或加密离线存储，保存原Key、对象大小和校验值。已逻辑删除/待清理对象与正式对象分列；恢复不把deleted/temp自动改成active，不修改已存引用。
4. 在隔离网络创建空MySQL8.4实例，导入SQL、核对迁移来源及表/FK/全文索引；恢复对应对象和必要存储凭据。运行ready、fixture业务登录及有权附件读取，验证越权不可读、旧快照不变；成功后才规划切换入口。
5. 记录恢复耗时、数据/对象数量、丢失窗口和失败项，达到要求后再填写RPO/RTO证据。应用回滚先核对schema兼容，不使用migrate reset回滚生产。

本机仅完成Compose配置解析、本地Nginx语法检查（临时证书和路径/DNS适配）、ready真实成功/失败及seed重复执行。实际容器镜像、8.4迁移、TLS/IP限流、多副本故障切换、备份/对象恢复和容量测试仍待部署环境执行。
