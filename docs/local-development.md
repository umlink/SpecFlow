# SpecFlow 本地环境搭建与启动指南

从一份新源码和一个空的 MySQL 数据库开始，在本机运行 Web 和 API。全程只需要本地数据库和可下载依赖的网络。基本协作功能无需七牛、模型 API Key、SpecFlow Skill 或公司内部数据。

先选一种结果，两条路径共用前四步。

- **快速体验（推荐）**。第 5 步创建平台管理员，再创建独立的演示组织。用演示账号进入已有项目，查看需求和任务。
- **空白实例**。第 5 步只创建平台管理员。登录后从平台管理创建组织，再由组织成员开展项目协作。无需导入业务数据。

交给 AI 时可直接复制以下指令。

> 按 docs/local-development.md 的快速体验路径运行当前源码。先检查版本、端口、现有配置和实际数据库目标。保留已有文件与进程，使用独立的新本地库和随机凭据。逐步执行，失败先定位，遇到库归属不明、权限不足或身份冲突时暂停相关操作。完成第 7 步，报告访问地址、账号名、密码保存位置、验证结果和未启用能力。不要输出密钥或密码。

## 1. 准备工具和源码

Windows 用 PowerShell，macOS 和 Linux 用终端。后续命令均在包含 `server/`、`web/` 的**仓库根目录**执行，除非标明在 MySQL 中执行。尖括号内容需要替换。

| 工具                                         | 准备方式                                                                 | 检查                           |
| -------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------ |
| [Git](https://git-scm.com/downloads)         | 按系统安装，已有源码可跳过克隆                                           | `git --version`                |
| [Node.js](https://nodejs.org/dist/v22.23.4/) | 推荐 22.23.4，已有 nvm 可执行 `nvm install 22.23.4` 和 `nvm use 22.23.4` | `node -v`                      |
| pnpm                                         | 缺少时用 Node 自带的 npm 执行 `npm install -g pnpm@10.33.4`              | `pnpm -v` 应为 `10.33.4`       |
| MySQL                                        | 推荐 8.4，下一步可选本机安装或 Docker                                    | 连接后执行 `SELECT VERSION();` |

前后端均严格检查 Node 版本。使用其他版本前核对 [server/package.json](../server/package.json) 与 [web/package.json](../web/package.json) 的 `engines.node`，不必替换全局环境。Windows 若不允许执行 ps1，可用 `npm.cmd`、`pnpm.cmd`。

从仓库页面复制克隆地址，已有源码直接进入根目录。

```sh
git clone <仓库克隆地址> specflow
cd specflow
```

分别安装两个应用的依赖，等每条命令成功退出后再继续。首次安装会下载 Prisma 引擎。

```sh
pnpm --dir server install --frozen-lockfile
pnpm --dir web install --frozen-lockfile
```

## 2. 准备独立的 MySQL 空库

### 方式 A · 本机 MySQL

安装 [MySQL Community Server](https://dev.mysql.com/downloads/mysql/) 和命令行客户端，初始化管理员密码并启动 MySQL 服务。已有服务可直接使用。默认连接本机 `3306`，用具有建库和创建用户权限的本地账号登录。

```sh
mysql -h 127.0.0.1 -P 3306 -u root -p
```

### 方式 B · Docker 只启动数据库

安装并启动 [Docker](https://docs.docker.com/get-started/get-docker/)，确认 `docker version` 可访问服务端。在仓库外创建私有文件 `mysql-local.env`，写入一行 `MYSQL_ROOT_PASSWORD=<独立随机密码>`。下方替换为文件的实际路径。容器只向本机映射端口，数据保存在命名卷。已有同名容器或卷时先核实归属，新建环境请换名。

```sh
docker run -d --name specflow-mysql --env-file "<mysql-local.env 的绝对路径>" -p 127.0.0.1:3306:3306 -v specflow-mysql-data:/var/lib/mysql mysql:8.4
docker logs --tail 20 specflow-mysql
docker exec -it specflow-mysql mysql -u root -p
```

等待 MySQL 初始化完成再登录。宿主机 3306 已占用时可改为 `127.0.0.1:3307:3306`，第 3 步也改用 3307。完整的[部署 Compose](../deploy/README.md) 默认不向宿主机开放 MySQL 端口。

### 两种方式都要执行的 SQL

在本地终端生成一个数据库用户密码，后续每个密钥或密码也各自重新生成一次。只在本机保存生成值，不发到聊天、日志或仓库。

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

在 MySQL 提示符下先核实实例及库名。下面使用 `specflow_local` 和 `specflow`。若库或用户已存在，请为新环境换名并同步修改后续配置，勿删除已有数据。

```sql
SELECT VERSION(), @@hostname, @@port;
SHOW DATABASES LIKE 'specflow_local';
```

将 `<数据库用户密码>` 替换为刚生成的值。**方式 B** 中宿主机连接经容器网络进入，将下面两处账号主机 `'127.0.0.1'` 都改成 `'%'`，保留上面的本机端口绑定。仅向开发账号授予该库的迁移和读写权限。

```sql
CREATE DATABASE specflow_local CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'specflow'@'127.0.0.1' IDENTIFIED BY '<数据库用户密码>';
GRANT ALL PRIVILEGES ON specflow_local.* TO 'specflow'@'127.0.0.1';
USE specflow_local;
SHOW TABLES;
exit
```

新库应返回空表集。已有实例再次启动时跳过建库和授权。不要在共享库执行重置、清表或 `db push`。

## 3. 配置服务端

第一次运行时复制 [server/.env.example](../server/.env.example)。下面的命令遇到已有文件会拒绝覆盖，此时只核对并补齐缺项。

```sh
node -e "const fs=require('node:fs'); fs.copyFileSync('server/.env.example','server/.env',fs.constants.COPYFILE_EXCL)"
```

在 `server/.env` 中编辑对应行，初始化字段需要去掉开头的 `#`。不要保留示例密钥或重复定义。以下是可独立使用的最小配置模板，替换所有尖括号后保存。

```dotenv
NODE_ENV=development
HOST=127.0.0.1
PORT=3000
APP_ORIGIN=http://127.0.0.1:5173
DATABASE_URL="mysql://specflow:<数据库用户密码>@127.0.0.1:3306/specflow_local?connection_limit=10&connect_timeout=10&pool_timeout=2"
JWT_ACCESS_SECRET=<随机值一>
CSRF_SECRET=<随机值二>

PLATFORM_ADMIN_EMAIL=admin@example.test
PLATFORM_ADMIN_USERNAME=admin
PLATFORM_ADMIN_PASSWORD=<平台管理员密码>

# 空白实例省略下面两项
DEMO_OWNER_EMAIL=demo-owner@example.test
DEMO_OWNER_PASSWORD=<演示账号密码>
```

- `DATABASE_URL` 使用开发账号，用户名和密码中的特殊字符需要分别做 URL 百分号编码，例如 `@` 写为 `%40`。上一步生成的十六进制密码可直接使用。检查终端中是否已有同名环境变量覆盖文件，尤其是数据库地址。不要打印完整连接串。
- JWT 和 CSRF 密钥各至少 32 个字符，分别生成。平台密码 8～128 个字符，演示密码 12～128 个字符。平台用户名 1～64 个字符，不含空白或 `@`。两个账号使用不同邮箱和密码。
- `APP_ORIGIN` 必须与浏览器访问的协议、主机和端口一致，不带路径。前端默认不需要 `.env`。保留示例中的 `LOG_LEVEL=info`、`TRUST_PROXY_CIDRS=[]` 即可。
- 只在本机保管 `.env`，不提交。凭据已存入密码管理器后可在初始化成功后移除初始化用的 `PLATFORM_ADMIN_*`、`DEMO_OWNER_*`。不要移除运行用的数据库地址和认证密钥。

## 4. 初始化数据库结构

先确认终端实际读取的主机、端口和库名。下列命令只显示目标地址和路径。默认示例应输出 `127.0.0.1:3306 /specflow_local`。若与第 2 步不一致，先处理配置或终端变量冲突。

```sh
node --env-file=server/.env -e "try{const u=new URL(process.env.DATABASE_URL);console.log(u.host,u.pathname)}catch{console.error('Invalid DATABASE_URL');process.exitCode=1}"
```

确认目标后执行以下命令。生成客户端后，`db:check` 会连接 MySQL 并列出库名和表数。首次使用空库时应看到 `connected: true`、`tableCount: 0`。如果原本预期为空却发现已有表，先停下来核实。

```sh
pnpm --dir server db:generate
pnpm --dir server db:check
```

再按顺序应用仓库内的迁移，检查最终状态。

```sh
pnpm --dir server db:migrate:deploy
pnpm --dir server db:migrate:status
```

看到 `Database schema is up to date!` 后继续。无需另找 SQL 备份、手工导入基础表或运行测试夹具。

## 5. 创建登录账号

两条路径都先创建平台管理员。

```sh
pnpm --dir server platform:init
```

首次成功返回 `initialized: true`。相同邮箱、用户名和平台管理员身份再次执行返回 `initialized: false`，不会改密。这个账号用于平台管理，不会自动加入演示组织。

**快速体验**再执行以下命令，空白实例跳过。

```sh
pnpm --dir server seed:demo
```

两个初始化命令都会先构建后端，等待命令完成。演示脚本返回组织和项目 ID，创建下列内容。重复执行保留已有密码、角色和编辑内容，遇到身份或标识冲突时停止，先核对目标库和已有账号。

| 对象     | 初始值                                                  |
| -------- | ------------------------------------------------------- |
| 演示账号 | `aiflow-demo-owner`，默认邮箱 `demo-owner@example.test` |
| 组织     | SpecFlow 独立演示组织（`aiflow-demo`）                  |
| 项目     | 研发协作演示                                            |
| 需求     | 体验需求、任务与工时协作                                |
| 任务     | 阅读演示需求并记录实际投入                              |

## 6. 启动服务

保持两个终端运行。终端一启动 Nest API，等待服务监听 `127.0.0.1:3000`。

```sh
pnpm --dir server start:dev
```

终端二启动 Vite，它会将浏览器的 `/api` 请求转发到本机 3000 端口。

```sh
pnpm --dir web dev
```

如有端口冲突，先确认占用者，不要终止无关服务。

- 后端换到 3001 时，改 `server/.env` 中的 `PORT=3001`。启动前端前，在同一终端执行 PowerShell 的 `$env:API_PROXY_TARGET='http://127.0.0.1:3001'` 或 macOS/Linux 的 `export API_PROXY_TARGET=http://127.0.0.1:3001`。
- 前端固定使用 5173，端口占用时会退出。改用 `pnpm --dir web exec vite --host 127.0.0.1 --port 5174 --strictPort` 时，同步设置后端 `APP_ORIGIN=http://127.0.0.1:5174`。
- 改配置后重启对应进程，并替换下文中的端口。不要混用 `localhost` 和 `127.0.0.1`。

## 7. 验证运行结果

可在第三个终端执行以下检查，换端口时相应调整。依次检查 API 进程、数据库连通性和 Vite 代理，三次都应返回 HTTP 200。

```sh
node -e "Promise.all(['3000/api/health/live','3000/api/health/ready','5173/api/health/ready'].map(async path=>{const r=await fetch('http://127.0.0.1:'+path);console.log(path,r.status);if(r.status!==200)process.exitCode=1}))"
```

- [ ] 依赖安装、客户端生成、迁移和所选初始化命令均成功。就绪检查会执行 MySQL 查询，不验证业务表完整性或七牛。
- [ ] 打开 [Web 登录页](http://127.0.0.1:5173/login)，使用 `admin@example.test` 和 `PLATFORM_ADMIN_PASSWORD` 对应的密码登录。打开[平台管理](http://127.0.0.1:5173/platform)，确认能看到创建组织入口。若改过邮箱，请使用实际值。
- [ ] 空白实例到此即可。首次使用可从平台管理创建组织，填写负责人邮箱，把页面生成的邀请链接交给对应负责人领取组织。
- [ ] 快速体验时，退出平台账号或打开独立隐私窗口，使用 `aiflow-demo-owner` 和 `DEMO_OWNER_PASSWORD` 对应的密码登录。
- [ ] 进入「SpecFlow 独立演示组织」，打开「研发协作演示」，分别在需求和任务中核对第 5 步列出的标题。

## 8. 日常启动与更新

1. 确保 MySQL 已启动。若使用上面的容器，执行 `docker start specflow-mysql`。
2. 代码未变时直接执行第 6 步。无需重新建库、复制配置或初始化账号。
3. 更新源码后，依赖或锁文件有变化时重新执行第 1 步的安装命令。Prisma schema 或迁移有变化时，先停止后端，确认数据库目标并备份需要保留的数据，再执行第 4 步。已应用的迁移会跳过。
4. 在前后端终端各按一次 Ctrl+C 停止。独立的数据库容器可用 `docker stop specflow-mysql` 停止，保留数据卷。不要停止其他应用共用的 MySQL。

## 9. 按需开启的能力

| 能力                                                     | 需要补充的配置                                                                                                                                                                                                                                                   |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 组织、项目、需求、任务、迭代、测试、缺陷和工时等文本业务 | 本文的基础配置即可，操作受账号权限约束                                                                                                                                                                                                                           |
| 私有附件与交互稿                                         | 从七牛私有空间取得 `QINIU_ACCESS_KEY`、`QINIU_SECRET_KEY`、`QINIU_BUCKET`、`QINIU_REGION`、`QINIU_PRIVATE_DOMAIN`。按[存储和预览说明](../deploy/README.md#七牛与交互稿预览)配置预览来源 `REQUIREMENT_PREVIEW_ORIGIN`。未使用时保持七牛变量为注释，不能赋空字符串 |
| 项目机器人                                               | 用第 2 步的命令单独生成 64 位十六进制 `PROJECT_WEBHOOK_KEY`，妥善保管，再到项目中配置机器人。未设置时无法启用或测试机器人                                                                                                                                        |
| 让编码助手读写平台业务数据                               | 需要外部 AI 宿主、Skill 和个人组织令牌，见[接入说明](../web/docs/developer-access.md)。仅用 AI 搭建本地环境可跳过                                                                                                                                                |
| 集成测试                                                 | 另设专用 `TEST_DATABASE_URL`，遵循[后端验证说明](../server/README.md#验证与契约)，不要指向开发库                                                                                                                                                                 |

## 10. 遇到问题

| 现象                                      | 先检查和处理                                                                                                                                                                                       |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 版本不匹配或安装失败                      | 在实际运行终端检查 Node、pnpm 版本和当前目录。确认能访问 npm 仓库及 Prisma 引擎下载地址，再重试失败的命令。不要删除锁文件或跳过依赖脚本                                                            |
| 找不到 Prisma Client                      | 确认后端依赖安装完成，重新执行 `pnpm --dir server db:generate` 后重启后端                                                                                                                          |
| 连接被拒绝、认证失败或 ready 返回 503     | 检查 MySQL 服务、端口、URL 编码和账号允许的连接来源。有客户端时用 `mysql -h 127.0.0.1 -P 3306 -u specflow -p specflow_local` 测试登录，执行 `SELECT DATABASE(), CURRENT_USER();` 与 `SHOW GRANTS;` |
| 迁移失败或提示表不存在                    | 确认实际库名、建表及修改表权限，查看 `db:migrate:status` 和首条失败 SQL。存在失败记录时先查明原因，不要盲目重试或重置库                                                                            |
| 初始化失败或账号无法登录                  | 检查构建输出、`server/.env` 中的注释、密码长度、邮箱冲突和终端同名变量。重跑初始化不会修改已有密码。管理员恢复见[运维说明](../deploy/README.md#平台和演示初始化)                                   |
| 登录后没有组织或项目                      | 确认执行了 `seed:demo`，并使用演示账号。平台管理员与演示组织负责人是独立账号                                                                                                                       |
| 页面打不开、接口失败、CSRF 或 Cookie 异常 | 按第 7 步逐个检查，直连正常但代理失败时检查 `API_PROXY_TARGET`。登录异常时核对浏览器实际来源与 `APP_ORIGIN`，重启后重新登录                                                                        |
| 文本正常但附件上传或预览失败              | 检查第 9 步的私有空间、域名和预览来源，基础就绪探针不检查这些服务                                                                                                                                  |
