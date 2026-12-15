# curl 固定调用模板

仅宿主 HTTP 工具不可用、当前会话选择 curl 时读取。Windows 的 PowerShell 使用本机 `curl.exe`，macOS/Linux 的 bash/zsh 使用 `curl`，不把 PowerShell 的 `curl` 别名当作 curl。所选 curl 须支持从 stdin 读取 header；已知不支持时改选已有宿主 HTTP/PowerShell，不自动升级。本页是宿主内存中的调用示例，不保存成运行脚本或安装客户端。

## 已备输入

从接口 [固定模板](request-building.md) 一次取得以下值；示例中的变量由宿主在工具内部赋值，示例不是可原样发送的业务请求：

- `sf_url` / `$sfUrl`：可信 origin 加接口 path；上传的 query 使用 URL 查询序列化器编码，不对整条 URL 再编码。
- `sf_token` / `$sfToken`：该接口所需 PAT 或当前短期会话 Token，仅在工具内存传递。非空且不含 CR/LF，不把值展开到工具调用文本。
- `sf_body_file` / `$sfBodyFile`：按接口 body 填好并序列化的 UTF-8 无 BOM JSON 文件，认证空对象也写 `{}`。
- `sf_response_file` / `$sfResponseFile`：私有临时响应路径。普通请求可放当前项目已忽略的 `.specflow/.transport/`；认证响应可能含 Token，仅作为临时凭据文件由工具解析，取值后立即删除。

所有终端值由宿主变量传递，不把用户文本写进 shell 源码。只执行当前所需分支；响应在工具侧解析，尤其不得将兑换会话的完整响应输出到聊天或日志。纯 curl 不能完成 JSON 脱敏解析，需宿主已有 JSON 处理能力；不为此自动安装 jq、Python 或 Node.js。

## Windows：PowerShell + curl.exe

参数使用数组，避免字符串拼接和多层引号；Authorization 经标准输入传给 curl，不放在进程参数中：

```powershell
$sfArgs = @(
  '--disable', '--globoff', '--silent', '--show-error',
  '--request', 'POST', '--connect-timeout', '10', '--max-time', '35',
  '--header', '@-', '--header', 'Accept: application/json',
  '--header', 'Content-Type: application/json; charset=utf-8',
  '--data-binary', ('@' + $sfBodyFile),
  '--output', $sfResponseFile, '--write-out', '%{http_code}', '--url', $sfUrl
)
$sfHttpStatus = ("Authorization: Bearer " + $sfToken) | & curl.exe @sfArgs
$sfTransportExit = $LASTEXITCODE
```

PowerShell 7 在 macOS/Linux 选择 curl 时，用 `curl` 可执行文件代替 `curl.exe`，其他参数相同。

## macOS / Linux：bash 或 zsh + curl

禁用 shell 跟踪，变量引用必须带双引号；状态输出单独捕获，JSON 正文留在文件：

```sh
set +x
sf_http_status=$(printf 'Authorization: Bearer %s\n' "$sf_token" |
  curl --disable --globoff --silent --show-error \
    --request POST --connect-timeout 10 --max-time 35 \
    --header @- --header 'Accept: application/json' \
    --header 'Content-Type: application/json; charset=utf-8' \
    --data-binary "@$sf_body_file" \
    --output "$sf_response_file" --write-out '%{http_code}' --url "$sf_url")
sf_transport_exit=$?
```

## 单文件 multipart：仅替换上传参数

使用同一平台分支及其其他参数，**移除** JSON 的 Content-Type 和 `--data-binary`，新增一个 `--form` 参数。让 curl 自行生成 boundary；不把文件路径当文件内容。

将已确认文件原样复制到本次私有临时目录，并用该目录作为当前请求的工作目录。临时文件使用 `payload` 加表中对应的实际扩展名；仅传输副本，确认内容及摘要保持不变，挂载节点名称仍取已确认名称。这样不再为 Windows 路径反斜杠或文件名中的引号/分号重新组装 curl 表单语法。

| category  | 固定新增参数                                                 |
| --------- | ------------------------------------------------------------ |
| prd       | `--form 'file=@payload.md;type=text/markdown'`               |
| prototype | `--form 'file=@payload.html;type=text/html'`                 |
| prototype | `--form 'file=@payload.zip;type=application/zip'`            |
| prototype | `--form 'file=@payload.7z;type=application/x-7z-compressed'` |
| prototype | `--form 'file=@payload.rar;type=application/vnd.rar'`        |
| prototype | `--form 'file=@payload.tar.gz;type=application/gzip'`        |
| prototype | `--form 'file=@payload.tgz;type=application/gzip'`           |

PowerShell 数组对应加入 `'--form', 'file=@payload.md;type=text/markdown'` 两项，交互稿同理。query 只包含真实 projectId、requirementId、category；请求体只有一个 file 字段。上传使用 120 秒总超时、10 秒连接超时，仍只发送一次；其超时结果按上传未知规则处理。

## 返回与清理

- `sf_transport_exit` / `$sfTransportExit` 非零表示传输或本地调用失败；写请求结果可能未知，不切换工具再发。零仅表示传输完成，4xx/5xx 仍需按 HTTP 状态处理。
- 单独取 `sf_http_status` / `$sfHttpStatus` 并按公共协议解析文件；不使用 `--fail` 吞掉错误响应，不把进程退出码当业务 code。普通 JSON 响应超过 1 MiB 视为不完整，不将截断内容用于业务决策。
- `--disable` 必须是 curl 第一个参数，避免默认 curl 配置改变重定向、输出或请求行为。保持证书校验，不加 `--location`、`--retry`、`--insecure`、verbose/trace；3xx 直接停止该调用。
- JSON、正文中的中文、换行、引号、`$`、反引号等只保存在序列化文件里，使用 `--data-binary @文件` 发送，不拼进命令。Token 从内存/已指定凭据文件读取，包含秘密的 stdin 不单独打印。
- 解析完成后清理本次临时响应和上传副本；写入恢复记录保留的是原业务参数、键和阶段，不保留认证响应或请求头。

参数依据：[curl 官方手册](https://curl.se/docs/manpage.html) 的 header、data-binary、form、disable、write-out 与超时选项。仅复用已可用的 curl，不因本文示例要求安装或升级工具。

## 声明的资料下载

仅 [原稿下载](api/download-resource.md) 使用：保留 JSON 请求体，将 Accept 改为 application/octet-stream，增加 `--dump-header` 保存本次私有响应头。HTTP 200 后核对 Content-Type、X-Content-Revision、X-Content-SHA256 与实际文件字节；HTML 或静态压缩包最多 20 MiB、PRD 最多 1 MiB，按本次 category 选用。错误状态仍按 JSON 错误外壳处理，错误页、缺头或不完整内容不移动为原稿。成功文件移至本次 `.specflow/drafts/`，记录资源/修订/hash；随后只清理临时头和传输副本，不删除原稿。不打印凭据或自动执行文件。
