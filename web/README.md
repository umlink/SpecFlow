# AIFlow Web

由 create-vite 9.3.3（react-ts）初始化；shadcn 4.23.0 CLI 建立 Base UI / neutral 主题与基础 Button。业务页面尚未实现。

## 启动

最低支持 Node 22 LTS；当前锁定 Node 22.23.4、pnpm 10.33.4。

```powershell
nvm use 22.23.4
pnpm install --frozen-lockfile
pnpm dev
```

访问 http://127.0.0.1:5173。开发代理将 /api 转发至 http://127.0.0.1:3000；另一个终端在 server 目录运行 pnpm start:dev。

## 验证

```powershell
pnpm lint
pnpm typecheck
pnpm format:check
pnpm build
pnpm test
pnpm api:check
pnpm exec playwright install chromium
pnpm test:e2e
```

E2E 会先构建并启动 server，再启动 Vite；两应用须已安装依赖。使用固定端口 3000/5173，端口占用时失败，不复用未知服务。需要使用本机 Edge 时，先设置 $env:PLAYWRIGHT_CHANNEL='msedge'。

## API 类型

web/openapi.json 是已确认的后端快照，生成文件带输入 SHA-256；离线安装后不依赖后端运行。

```powershell
pnpm --dir ../server openapi:export
Copy-Item ../server/openapi.json ./openapi.json
pnpm api:generate
pnpm api:check
```

当前仅有进程存活探针。生成类型不是运行时数据验证，也不代表认证、数据库或业务接口已实现。后续业务请求放 feature api/query，通过 src/lib/api/client.ts 调用；认证刷新和业务错误归一随认证用例落实。

开发规范见 [docs/development.md](docs/development.md)，版本以 package.json 和 pnpm-lock.yaml 为准。
