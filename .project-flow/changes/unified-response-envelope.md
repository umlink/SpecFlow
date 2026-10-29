# 统一响应外壳

日期：2026-10-29

关联：REQ-001、REQ-009、NFR-002；横断 HTTP 契约，不新增业务能力。

## 目标

所有 JSON 接口成功与失败使用同一外壳，`code` 表达数字业务状态，`success` 表达服务逻辑是否成功：

```json
{ "code": 0, "data": {}, "message": "OK", "success": true, "requestId": "req-1" }
```

```json
{
  "code": 1301,
  "data": null,
  "message": "The operation is not allowed.",
  "success": false,
  "requestId": "req-2",
  "errors": [{ "path": "title", "code": "INVALID_VALUE", "message": "Invalid value." }],
  "aiRequestId": "0190..."
}
```

## 已确认语义

- 范围：除 AI 流式接口外的全部 JSON 接口。当前代码没有 SSE/流式 AI 端点；4 个 AI 端点返回 202 + JSON，按外壳处理。
- 错误也套壳，保留真实 HTTP 4xx/5xx；不把业务失败包装成 HTTP 200。
- `requestId`、`errors`、`aiRequestId` 存在时放外层。
- 成功 `code=0`；错误使用数字码，内部稳定英文码集中映射。
- 不套壳：204 无正文、CSV/附件下载流、健康检查探针。

## 实现

- 新增 `EnvelopeInterceptor`，注册在 `StandardSchemaSerializerInterceptor` 之前：序列化仍校验领域对象，外壳最后添加。
- 新增 `@RawResponse()`，健康检查保持原样；`StreamableFile` 和 204 由拦截器跳过。
- `ProblemFilter` 改为输出错误外壳，保留 HTTP 状态、`Retry-After` 和错误码映射。
- 新增 `error-code-numbers.ts`：1xxx 通用、11xx 身份、12xx 项目、13xx 工作项、14xx 工时、15xx 附件、16xx AI。
- OpenAPI 导出时统一包裹 2xx JSON schema；错误媒体类型改为 `application/json`。
- 前端 `expectApi` 集中解包 `data`，`apiError` 解析同一外壳；`ApiError.code` 为数字或浏览器本地字符串码。
- 集成测试通过 `test/support/envelope.ts` 统一读取 payload；任务集成测试额外用 `rawJson` 断言成功/错误外壳。

## 例外与影响

- 幂等回放仍复用同一 `data`，但每个 HTTP 请求的 `requestId` 不同，因此原始 body 不再逐字节相等；测试改为比较 payload。
- 健康检查成功响应仍是 `{status:"ok"}`，不套壳。
- 这是全站 breaking change，所有非本仓消费者需同步。

## 验证

- `pnpm typecheck`、`pnpm test`、`pnpm test:e2e`：通过。
- `web pnpm typecheck`、`pnpm test`、`pnpm api:check`：通过。
- `pnpm openapi:export`：112 个 2xx JSON 响应已包裹，2 个健康检查保持原样。
- 集成测试：任务切片通过；全量结果以最终回归记录为准。
