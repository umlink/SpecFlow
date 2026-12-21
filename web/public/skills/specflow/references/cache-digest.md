# 缓存摘要

仅使用磁盘时按需读取一次。在工具内复用下面的计算方式。无法保证原文字节、互斥或原子替换时仅用在线核实的内存数据，不安装工具，不追加探测请求。

## 输入

- 统一使用无 BOM 的 UTF-8 和 SHA-256 小写十六进制。scope 沿用 `["origin","tenantId","userId","personalTokenId"]`，四项依次替换为规范化的 ASCII origin 与已核实 UUID，保留引号，不插入空白，不转义斜杠。
- schema=2 的摘要按下表从左至右以单个 LF 连接各项。正文以外均为已核实的单行标识、字面量或无前导零的十进制非负整数。保留 0、空正文和正文原有换行，不额外追加换行。不得将凭据放进摘要或文件。
- 模块新增或变化时将业务数据一次编码为紧凑 JSON 字符串 payloadJson，作为字符串存入外层清单。读取时只解开外层，用原字符串验摘要，再解析其中数据。禁止将解析后的对象再次序列化来验摘要。保留未变模块的原字符串。PRD 文件保存 schema、scope、projectId、requirementId、resourceId、attachmentId、contentRevision、原文件 sha256、markdown 与本地摘要 digest。PRD 和规则直接使用解码后的原文，文件读写禁止换行转换。

需求、目录和任务的版本字段及 taskSetHash 均取自同一份 manifest.current。需求摘要始终包含其中的 contentChangeRevision，值为 0 也保留。缺失时需求模块失效。是否将该值放入请求的 known 另按[读写步骤](cache.md#读写步骤)判断。

| 数据   | 顺序（反引号表示固定文本）                                                                                 |
| ------ | ---------------------------------------------------------------------------------------------------------- |
| 需求   | scope、projectId、requirementId、`requirement`、requirementVersion、contentChangeRevision、payloadJson     |
| 目录   | scope、projectId、requirementId、`resources`、treeVersion、payloadJson                                     |
| 任务   | scope、projectId、requirementId、`tasks`、taskSetHash、payloadJson                                         |
| PRD    | scope、projectId、requirementId、`prd`、resourceId、attachmentId、contentRevision、原文件 sha256、Markdown |
| 引导词 | scope、projectId、`rules`、version、contentMd                                                              |

## 工具模板

选择宿主已有能力。scope 将完整数组文本作为唯一输入。其余摘要按上表传字符串列表，最后一项允许多行或为空。旧格式、缺项、摘要不符均按[缓存失效规则](cache.md#失效与恢复)处理，不用旧值生成新摘要。

```powershell
function Get-SpecflowDigest([string[]]$Parts) {
  $hash = [Security.Cryptography.SHA256]::Create()
  try {
    $bytes = [Text.UTF8Encoding]::new($false, $true).GetBytes(($Parts -join "`n"))
    return [BitConverter]::ToString($hash.ComputeHash($bytes)).Replace('-', '').ToLowerInvariant()
  } finally { $hash.Dispose() }
}
```

```python
import hashlib

def specflow_digest(parts):
    return hashlib.sha256('\n'.join(parts).encode('utf-8')).hexdigest()
```
