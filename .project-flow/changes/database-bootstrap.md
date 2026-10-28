# NestJS / Prisma 数据库初始化

## 目标与边界

用户提供开发数据库连接串并要求尝试初始化，随后明确用于 NestJS/Prisma。关联 NFR-001/005/006、REQ-010 与现有逻辑数据模型。先建立 Prisma 6 配置、检查目标库，再以可重复的迁移初始化；不清库、不 reset、不覆盖已有表，不部署/推送或创建默认账号。

## 行为与验收

使用环境变量提供连接；连接失败只记录脱敏原因。初始化前检查实际 MySQL 版本、字符集、目标库和已有表；存在既有数据/表时先核对迁移来源，不能直接推送新结构覆盖。迁移后检查真实表及迁移状态，重复执行无待应用迁移。框架验证不能作为业务权限/并发验收。

## 契约与数据影响

添加 Prisma 6 schema、客户端生成和迁移配置；现已按data-model r6建立35个Prisma模型、423个标量字段及外键；原生SQL补充ngram、敏感列比较规则和三个CHECK。用户此前明确不为成员另加version，本轮保持。凭据仅置于 git 忽略的本地环境文件或进程环境，不进入示例、日志和提交。当前不改业务 API 或生成 OpenAPI。

## 最小任务

1. 核对运行时及已选 Prisma 6 依赖，保留原锁文件与所有用户修改。
2. 建立环境配置，先以 Prisma 检查真实目标库。
3. 确认可安全初始化后生成/应用迁移，验证实际状态。
4. 更新命令、验证结果和真实限制。

## 验证结果

已通过 NestJS/Prisma 链路完成开发库初始化。首次 `prisma db pull --print` 返回P4001空库，随后只对该空库执行已提交SQL；未使用reset/db push、未清空数据、未建默认账号。凭据位于0600权限的本地.env，Git忽略；示例为占位值。先前MySQL客户端强制TLS失败并不代表原连接串不可用于Prisma，不将连接成功记为TLS验收。

- 环境：macOS arm64，临时工具链Node24.22.1/pnpm10.33.4；Prisma与Client均6.19.3。仓库指定22.23.4在本轮nvm下载未成功，使用package engines允许的24LTS，未改仓库运行时基线或绕过engine检查。
- 实库：8.0.30-cynos、utf8mb4、ngram_token_size=2。生产MySQL8.4选型保留；本次只验证此开发实例，不声明8.4及完整容量达标。
- `db:validate`、`db:generate`：通过。
- `db:migrate:deploy`：已应用20261028000100_initial_schema；再次执行无待应用迁移。`db:migrate:status`：up to date。
- `db:check`：36表（35业务/基础设施表+_prisma_migrations）；`prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code`：无差异。
- 真实information_schema/SHOW CREATE TABLE核对：423标量列、3处ngram全文索引、3个CHECK、6个敏感比较列和time_entries.task_id的RESTRICT删除策略通过；未以Prisma diff替代原生SQL核对。
- `typecheck`、`lint`、`test`（3项）、`test:e2e`（4项Fastify）、`build`：通过。框架测试未执行真实业务授权/状态/并发。
- `format:check`、`git diff --check`通过；编译后Nest ApplicationContext通过DI取得PrismaService并真实执行SELECT 1、正常关闭通过；非忽略文件凭据扫描通过，本地.env确认为Git忽略且权限0600。

## 交付与限制

后端新增schema/迁移、DatabaseModule/PrismaService、环境校验及db命令、只读检查脚本和README；package/lockfile固定Prisma6，pnpm仅增加三个Prisma构建脚本白名单，未启用无关统计脚本。共享文档更新根AGENTS、architecture/data-model当前实施状态、本记录及progress/evidence；保留所有原有未提交修改。无新业务API，因此未改OpenAPI生成物。

尚无业务Service/认证、UUIDv7生成辅助函数、数据库业务并发/Testcontainers/性能验收或演示seed。版本/精确工时/快照等字段已建表不代表对应产品行为已完成；本轮未部署应用或提交/推送。
运行环境及真实结果完成后补充。
