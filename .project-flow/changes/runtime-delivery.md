# BE-23 就绪探针与运行交付

## 目标与边界

关联REQ-010、API§10、AC-027/028/060/061。提供真实MySQL就绪探针、独立幂等演示初始化、双副本Compose/Nginx及备份恢复说明；不执行生产部署，不将配置解析等同多实例验收。保留BE-22/BE-24最终总回归gate。

## 行为与验收

live不访问外部依赖，ready执行SELECT 1，数据库不可达503且不泄露地址；可选七牛/AI缺失不阻断文本ready。显式seed只新增保留标识的独立demo，二次运行保留密码/角色/状态/用户编辑内容；冲突拒绝。SIGTERM停止job领取、停止新HTTP并等待在途，再关闭应用/DB，15秒硬退出预算由根任务实现。

## 契约与数据影响

GET /api/health/ready；不新增业务表或迁移。server/scripts/seed-demo.mjs单独命令。Dockerfile区分迁移与DML运行镜像，Compose一次迁移、两个副本、Nginx HTTPS、无DB/server宿主端口；专用172.30.42.0/24网段，动态池172.30.42.128/25，唯一受信任代理172.30.42.2/32。基础不传空AI/Qiniu Key，分别选用配置override。

## 最小任务

ready与真实DB拒绝 → seed两次/不覆盖 → Compose/Nginx及运行密钥/备份恢复 → 实际main子进程SIGTERM → 静态质量与明确部署限制。

## 验证结果

2026-10-28：真实Fastify/MySQL与独立CLI/主进程4项通过（11.7s）：当前已迁移CynosDB8.0.30 ready成功、真实127.0.0.1:1数据库不可达503且live仍200/不泄露地址、seed CLI运行两次保留原密码及用户编辑并且成员/区间不重复、实际构建启动dist/main.js后ready成功并SIGTERM正常code0退出。子进程使用NODE_ENV=test和专用TEST_DATABASE_URL，不扫描共享开发库任务。

server全量typecheck、health/seed/runtime测试ESLint、相关Prettier与git diff --check通过。Docker Compose5.1静态config检查通过，包含基础及AI/Qiniu覆盖组合；MySQL权限初始化脚本sh -n通过。系统Nginx1.25.3经临时证书、路径和DNS替换后的nginx -t通过，未将其当容器Nginx1.28联调。

Docker daemon未运行（本机socket不存在），因此没有运行镜像构建、MySQL8.4迁移、双副本/TLS/IP限流/故障切换、真实云连通或恢复演练；未证明RPO/RTO与NFR容量。运行手册逐项列出待验证项，保留BE-22/BE-24总回归gate。根任务修改main/setup/config/package和既有e2e断言；本任务仅health、seed、测试、Docker/Compose/Nginx及根/服务端/部署运行文档。
