# PowerShell HTTP 固定调用模板

仅当前会话选择 PowerShell HTTP 时读取。使用 `System.Net.Http.HttpClient`，兼容 Windows PowerShell 5.1/.NET Framework 及 Windows/macOS/Linux 已有的 PowerShell 7；不依赖 `Invoke-WebRequest -Form`、`-SkipHttpErrorCheck` 等版本差异参数，不自动安装 PowerShell。

本页是宿主内存中的代码示例，不保存客户端脚本。输入变量由宿主在工具内部提供：`$sfUrl` 为可信目标，`$sfToken` 为该接口所需凭据，`$sfBody` 为接口模板替换后的原生对象；上传另有 `$sfUploadFile` 和 `$sfMime`，分别为已确认文件绝对路径和[上传模板](api/upload-resource.md)中对应的 MIME。不把秘密或用户正文展开为可见代码。

## 当前会话创建客户端一次

```powershell
Add-Type -AssemblyName System.Net.Http
$sfHandler = [System.Net.Http.HttpClientHandler]::new()
$sfHandler.AllowAutoRedirect = $false
$sfHandler.UseCookies = $false
$sfClient = [System.Net.Http.HttpClient]::new($sfHandler)
$sfClient.Timeout = [TimeSpan]::FromSeconds(35)
$sfClient.MaxResponseContentBufferSize = 1048576
```

不配置自动重试或取消证书校验。普通 JSON 调用复用当前客户端；上传另建相同配置、120 秒超时的客户端，不对已发送请求的客户端反复设置属性。

## JSON 请求：固定构造，不拼正文

Windows PowerShell 5.1 的 `ConvertTo-Json` 处理长篇中文 Markdown 时可能很慢。`-ErrorAction Stop` 仅处理错误，不限制耗时。构造长正文前优先选宿主原生 JSON 请求，或用已有独立序列化器配合 [curl.exe](http-curl.md) 发送文件。仍使用本模板时，等待序列化完成，避免重复构造或并发发送。

仅序列化模板声明的原生字段，不传入文件、响应对象或整个宿主上下文。在发送前完成序列化，失败立即停止。确认尚未调用 SendAsync 才能改用[已支持的工具](request-building.md#一次选择当前会话复用)构造同一请求。已调用或无法判断发送进度时，按[写入恢复](protocol.md#写入记录与恢复)处理写请求，禁止切换工具盲重发。

```powershell
$sfRequest = $null
$sfResponse = $null
$sfHttpStatus = $null
$sfEnvelope = $null
try {
  $sfRequest = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::Post, $sfUrl)
  $sfRequest.Headers.Authorization = [System.Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $sfToken)
  $sfRequest.Headers.Accept.ParseAdd('application/json')
  $sfJson = ConvertTo-Json -InputObject $sfBody -Depth 100 -Compress -ErrorAction Stop
  $sfRequest.Content = [System.Net.Http.StringContent]::new($sfJson, [System.Text.Encoding]::UTF8, 'application/json')
  $sfResponse = $sfClient.SendAsync($sfRequest).GetAwaiter().GetResult()
  $sfHttpStatus = [int]$sfResponse.StatusCode
  $sfRaw = $sfResponse.Content.ReadAsStringAsync().GetAwaiter().GetResult()
  if (-not $sfRaw.TrimStart().StartsWith('{')) { throw 'Expected JSON object' }
  try { $sfEnvelope = ConvertFrom-Json -InputObject $sfRaw -ErrorAction Stop }
  catch { throw 'Invalid JSON response' }
  if ($sfHttpStatus -ne 200 -or $sfEnvelope.success -isnot [bool] -or
      -not $sfEnvelope.success -or $sfEnvelope.code -isnot [ValueType] -or
      $sfEnvelope.code -is [bool] -or $sfEnvelope.code -ne 0) {
    # 仅在工具内部根据状态、错误码和 requestId 处理失败。
    throw "SpecFlow request failed (HTTP $sfHttpStatus)"
  }
  # 继续按接口校验 data，禁止直接输出认证响应。
} finally {
  if ($null -ne $sfResponse) { $sfResponse.Dispose() }
  if ($null -ne $sfRequest) { $sfRequest.Dispose() }
}
```

连续查询时将上面 JSON 段作为工具内的局部调用块复用，每次传入当前 URL、凭据与请求体。分步核对结果后再给下一步赋值，最外层 finally 释放本次创建的客户端。错误由工具内捕获，保留真实状态及可用的错误外壳按协议处理，禁止输出原始异常正文。

`$sfBody` 用普通哈希表/原生对象、整型、布尔、null 和数组，不用字符串拼 JSON。`ConvertTo-Json` 明确 `-Depth 100`，防止嵌套任务、检查或来源对象被默认深度截断；序列化后确认没有深度警告。请求体需要落盘时，用 `[IO.File]::WriteAllText($sfBodyFile, $sfJson, [Text.UTF8Encoding]::new($false))`，不要依赖不同 PowerShell 版本的 `Out-File` 默认编码。

## 上传：替换 Content，保留发送与清理

用相同请求头和 120 秒客户端，在 try 内将 JSON 序列化与 StringContent 两行替换为以下内容。`$sfUrl` 中 query 用 `[Uri]::EscapeDataString` 分别编码各个值，只包含 projectId/requirementId/category：

```powershell
$sfMultipart = [System.Net.Http.MultipartFormDataContent]::new()
$sfRequest.Content = $sfMultipart
$sfFilePart = [System.Net.Http.StreamContent]::new([IO.File]::OpenRead($sfUploadFile))
$sfFilePart.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::new($sfMime)
$sfMultipart.Add($sfFilePart, 'file', [IO.Path]::GetFileName($sfUploadFile))
```

只添加一个 file，让 HttpClient 生成 multipart boundary。构造失败时同样 Dispose 已建的请求/文件内容，释放文件句柄；发送后 Dispose 请求会清理关联 multipart 和文件流。实际字节来自已确认文件，不发送路径字符串、额外附件或凭据文件。

## 固定结果处理

不调用 `EnsureSuccessStatusCode()` 直接丢失错误正文。先依据 `$sfHttpStatus` 和已解析外壳判断；3xx/非 JSON/响应超限/传输异常均按公共协议处理，不能输出原始认证响应或异常中可能含有的业务正文。只读失败有界处理，写入异常标为结果未知，上传不自动重传；不因异常改用 curl 再发。

认证响应在工具内存读取 `data.accessToken`，不输出 `$sfRaw` 或整个 `$sfEnvelope`；普通业务请求返回所需 `data` 与 requestId。工作结束清理原始认证响应并 Dispose 客户端；`.specflow/config.json` 继续保留 origin/PAT，不将短期 Token 写回配置。

依据：[HttpClient 重定向配置](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.httpclienthandler.allowautoredirect)、[PowerShell JSON 序列化深度](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/convertto-json?view=powershell-5.1)。

## 声明的资料下载

仅 [原稿下载](api/download-resource.md) 使用独立客户端，复用上方 JSON 请求构造。其中 `$sfCategory` 取请求已选的 `prd` 或 `prototype`。

```powershell
$sfDownloadHandler = [System.Net.Http.HttpClientHandler]::new()
$sfDownloadHandler.AllowAutoRedirect = $false
$sfDownloadClient = [System.Net.Http.HttpClient]::new($sfDownloadHandler)
$sfDownloadClient.Timeout = [TimeSpan]::FromSeconds(35)
$sfDownloadClient.MaxResponseContentBufferSize = switch ($sfCategory) {
  'prd' { 1MB }
  'prototype' { 20MB }
  default { throw 'Unknown resource category' }
}
```

将请求头 Accept 改为 `application/octet-stream`，在 try 内通过 `$sfDownloadClient.SendAsync($sfRequest)` 发送，取真实状态后分支读取。finally 中释放请求、响应和专用客户端。HTTP 200 使用 `ReadAsByteArrayAsync()`，核对响应类型、X-Content-Revision、X-Content-SHA256、字节数及实际 SHA256，再用 `[IO.File]::WriteAllBytes()` 保存至本次 `.specflow/drafts/`；HTML 或静态压缩包最多 20 MiB、PRD 最多 1 MiB。不用字符串读取/JSON 解析改写原稿字节。错误状态按普通 JSON 响应的 1 MiB 上限解析错误外壳，不把错误页或不完整响应保存为原稿；认证头不输出，原稿不随普通传输临时文件清理。
