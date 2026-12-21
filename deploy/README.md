# 运行与恢复

Compose 提供 MySQL 8.4、一次性迁移、两个 Nest 副本和托管 SPA 的内部 HTTP Nginx。HTTPS、证书、协议跳转及 HSTS 由外部网关独立管理，应用和容器不强制 HTTPS。

## 配置与启动

项目群通知为可选功能。所有环境均需先执行 `20261215000100_project_webhooks` 和 `20261215000200_project_webhook_attempt` 迁移，再启动新服务。启用机器人时用 `openssl rand -hex 32` 生成独立的 `PROJECT_WEBHOOK_KEY`，通过服务端环境变量安全注入并妥善保管。所有副本必须一致，密钥丢失或更换后需重新填写各项目的地址。确认 `APP_ORIGIN` 是成员可打开的网页地址，允许服务端通过 HTTPS 访问所用的 `qyapi.weixin.qq.com` 或 `open.feishu.cn`。飞书支持关键词 `SpecFlow`，暂不支持额外签名密钥。

```sh
cp deploy/.env.example deploy/.env
# 编辑deploy/.env，设置独立随机凭据和实际公共origin；密码URL保留字符须编码
docker compose --env-file deploy/.env -f deploy/compose.yaml config --quiet
docker compose --env-file deploy/.env -f deploy/compose.yaml up --build -d
```

默认仅将容器 HTTP 入口绑定到 `127.0.0.1:8080`，同机网关转发到该端口；绑定地址和端口由 `HTTP_BIND_ADDRESS`、`HTTP_PORT` 配置。网关需覆盖 Host、X-Forwarded-For、X-Forwarded-Proto，分别保留实际公共主机、客户端 IP 和公共访问协议。`APP_ORIGIN` 始终填写浏览器实际访问的完整来源，HTTP 和 HTTPS 均可，不因内部端口变化而修改公共来源。MySQL 和 server 不映射宿主机端口。`migrate` 在数据库健康后单次执行并成功退出，副本才启动；每次新发布应重新执行迁移服务，不让各副本竞争迁移。已有 volume 不重跑数据库初始化脚本；升级旧部署时另用迁移账号核对运行用户仅有 SELECT/INSERT/UPDATE/DELETE。

Node镜像沿固定22.23.4基线，pnpm10.33.4；server运行镜像去除开发依赖，迁移镜像保留CLI，生产以node用户运行。MySQL卷持久化，上传仅使用有界临时目录，不使用附件共享卷；七牛对象是独立持久化边界。

默认资源上限：每个服务副本 0.5 CPU、512 MiB 内存、128 个进程，Node 堆上限 192 MiB；Nginx 为 0.25 CPU、64 MiB、64 个进程。两个应用副本与入口合计最多约 1.06 GiB 内存、1.25 CPU。迁移是一次性任务，限 0.25 CPU、256 MiB；使用 Compose 内置 MySQL 时另限 0.5 CPU、768 MiB。共享小主机优先在构建机产出应用文件，远端仅封装运行镜像，不同时编译或执行完整测试；容量上限仍须按实际负载验证。

每个服务副本的 `/tmp` tmpfs 为 256MiB，用于最多 8 份、每份 20MiB 的上传暂存并保留余量；tmpfs 消耗宿主内存，两个副本须合并计入内存预算。Web 镜像内含 `api-proxy.inc`，Compose 挂载仅用于覆盖。Nginx 1.28 upstream 使用 shared zone、Docker DNS `127.0.0.11` 和 `resolve`，后端容器 IP 改变后自动更新；非 Docker 部署须替换为对应可信 DNS。

普通 API 保持 15 秒代理/30 秒客户端预算。预览转发保留 Host 端口，公共来源使用非默认端口时需同时配置精确的 APP_ORIGIN/REQUIREMENT_PREVIEW_ORIGIN。仅配置修改不代表完成容器换 IP、并发暂存或网关验收。

专用 backend 网段 172.30.42.0/24，动态地址池 172.30.42.128/25，Nginx 静态 172.30.42.2。Fastify 仅信任 `["172.30.42.2/32"]`；容器 Nginx 仅从宿主网关 172.30.42.1 接受真实客户端 IP，并覆盖向后端发送的 X-Forwarded-For。入口仅绑定 loopback，外部网关必须覆盖客户端提供的转发头。换网段时同步 Compose 与两层信任配置并重新验证来源 IP。数据库每副本池 10，总连接至少预留两个池及迁移/运维余量。

`/api`与`/api/*`只代理后端，不回SPA；其他路由history fallback。请求体21MiB，普通API读取15秒，迭代关闭仍受服务端更短预算。Nginx流式代理不缓冲CSV/附件，未设置对非幂等命令的代理重试。认证及 CSRF Cookie 保留 HttpOnly、SameSite 和路径规则；Secure 标志跟随 APP_ORIGIN 的协议，不与 NODE_ENV 绑定。

HTTP 部署同样使用 `NODE_ENV=production`，保留生产凭据校验和后台任务。前端在 Web Locks 不可用时通过 IndexedDB 保持认证 Cookie 写请求的跨标签串行，并兼容 HTTP 下的 UUID 和复制操作；不在浏览器持久化凭据。

## 缺陷优先级库端命令

缺陷优先级可以试用库端写命令。先应用本版本全部迁移，再授予执行权。由数据库管理员向实际运行账号单独授予该过程的执行权。下面使用默认 Compose 的库和运行账号。

```sql
GRANT EXECUTE ON PROCEDURE krflow.specflow_edit_defect_priority TO 'krflow'@'%';
```

将 `DEFECT_PRIORITY_SQL_COMMAND=1` 传给 API 副本并滚动更新，即可试点。过程使用 `SQL SECURITY INVOKER`，沿用运行账号原有表权限。关闭开关并更新副本可恢复原有执行路径。试点前后对比相同环境的实际写请求和错误率。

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

需求交互稿预览由 `REQUIREMENT_PREVIEW_ORIGIN` 控制，支持与 `APP_ORIGIN` 相同或独立的 HTTP(S) 来源。独立来源由外部网关按 Host 转发至同一内部 HTTP 入口，TLS 仍由网关处理。Compose 将同一个值传给两个服务副本与 Nginx；Nginx 仅在两者不同时生成预览虚拟主机（同源时复用主站虚拟主机，避免 server_name 冲突），主站始终按该值生成 CSP 的 `frame-src` / `form-action` 许可。渲染入口 `/api/requirement-preview/render` 在主站上单独代理并覆盖继承的 `X-Frame-Options` / `frame-ancestors`，帧限制由服务端下发的 CSP 决定。留空时不启用预览，页面提示不可用。Nginx 配置模板生成到可写的 `/var/run`，原生 nginx 命令应使用 `-c /var/run/nginx.conf`。非 Compose 部署参考 `nginx/requirement-preview.conf.example` 并同步主站 CSP。

基础Compose完全省略可选Key。启用时在私密环境文件中填齐配置，并加入对应override；所有副本共享七牛私有Bucket与相应配置。

```sh
docker compose --env-file deploy/.env -f deploy/compose.yaml -f deploy/compose.qiniu.yaml up --build -d
```

平台不再配置模型。宿主模型与凭据由外部编码助手管理，不传给平台。七牛AK/SK、私有域名、区域及Bucket均只在服务端。ready不测试外部连通性；七牛真实上传读取另做诊断，不能用ready代替云联调。

## 探针与停止

```sh
curl --fail http://127.0.0.1:8080/api/health/live
curl --fail http://127.0.0.1:8080/api/health/ready
docker compose --env-file deploy/.env -f deploy/compose.yaml stop
```

live不依赖外部系统；ready成功只表示MySQL可查询，不证明七牛或完整业务正常。SIGTERM先停止领取job、停止新HTTP并等待在途，随后关闭应用/DB，固定15秒退出预算；Compose给20秒。超预算不能承诺在途请求完成，业务重试遵循原幂等和版本规则。滚动发布需先从入口摘流再停止单副本，保留另一个健康副本；实际摘流、长请求和任务竞争仍需双副本环境验收。

## 数据库、对象清单与恢复

数据库、七牛对象、部署密钥分别备份。压缩包交互稿的原包和 prototype_bundle_json 所列静态对象均须备份，不只复制主 storage_key。以下是运行步骤，尚未完成真实恢复演练，RPO≤24h/RTO≤4h不能据此宣称已达到。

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

已在单机 Docker 和现有 CynosDB 测试库验证镜像构建、双副本健康、ready 及认证会话。MySQL 8.4、外部 TLS 网关、多副本故障切换、备份/对象恢复和容量测试仍需在对应部署环境验收。
