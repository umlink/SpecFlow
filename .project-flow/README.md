# 项目文档阅读入口

当前编码助手仅支持 SpecFlow REST Skill，MCP 已禁用；旧 Skill/协议记录保留为历史，见[当前接入变更](changes/specflow-only-access.md)。

这份目录同时保存当前规则、实现变更和验证证据。默认只按下面的顺序读取，不遍历整个目录。

## 默认入口

1. [当前交付状态](changes/delivery-status-sync.md)：当前实现、剩余工作和已知验证边界。
2. [进度快照](progress.json)：任务状态与证据索引；只读取与当前任务相关的节点。
3. [简单 SDD 与跨仓约定](development.md)：需要修改代码或变更说明时读取。
4. 根据任务读取一份当前规则：产品用 [spec](spec.md)，状态/权限用 [state-review](state-review.md)，UI 用 [design](design.md)，架构/数据/API/技术基线分别用对应当前文档。
5. 只有需要核对某项实现或验证时，才打开 `changes/` 中对应的单个文件和 `evidence/` 中对应的证据。

## 当前规则文档

| 主题                 | 入口                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------- |
| 产品需求与验收       | [spec.md](spec.md)                                                                                         |
| 状态、权限与组合场景 | [state-review.md](state-review.md)                                                                         |
| 页面与交互           | [design.md](design.md)                                                                                     |
| 系统架构             | [architecture.md](architecture.md)                                                                         |
| 数据模型             | [data-model.md](data-model.md)                                                                             |
| API 设计输入         | [api-contracts.md](api-contracts.md)                                                                       |
| 技术选型与版本       | [tech-selection.md](tech-selection.md)、[version-compatibility-review.md](version-compatibility-review.md) |
| 全接口性能优化方案   | [2026-11-09 单轮审查](changes/api-performance-review-20261109.md)，含逐接口处置及一致性边界                |
| AI 提示词与能力边界  | [ai-prompts.md](ai-prompts.md)                                                                             |
| 文件与七牛接入       | [qiniu-integration.md](qiniu-integration.md)                                                               |

## 目录边界

- `changes/` 是按功能或修复保存的交付记录，不是默认阅读清单；只打开交付状态或当前任务指向的文件。
- `evidence/` 是命令、测试和静态核对产物；它们不替代当前规则，也不代表尚未执行的生产、云服务或浏览器验收。
- `history/` 只保存少量有用的上一版快照。更早的重复快照已清理，Git 提交历史仍可追溯。
