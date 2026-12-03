# 覆盖分析与用例生成

## 仅分析当前覆盖或需求变更影响

当前覆盖分析只执行下节的读取步骤，输出覆盖、缺口和依据后结束。需要交互行为时按实际节点修订 [读取静态语义](../../specflow/references/api/read-resource-text.md)。

变更影响分析从相关用例详情的 sourceSnapshotId [读取历史来源清单](../../specflow/references/api/get-source-snapshot.md)，与当前清单比较，再按明确 revision 区间 [分页读取变更](../../specflow/references/api/list-source-changes.md)；按需读取采用的历史/当前正文。用例来源不代表最近一次人工编辑或分析已确认的基线，已读进度也不能替代基线。无可靠基线、缺失采用资料或预期不明时说明缺口并停止；用户明确改做当前覆盖分析后才切换。报告影响和依据后结束；用户另行要求正式生成并保存时，进入下节。

## 从需求生成或补齐用例

1. [读取需求详情](../../specflow/references/api/get-requirement.md)（`includeRelatedTasks=false`）核对本次场景涉及的待明确项，再[读取当前来源快照](../../specflow/references/api/get-source-snapshot.md)。记录 `snapshotId`，使用该快照的正文、验收及已确认说明。待明确项或来源分歧只暂停受影响场景。存在采用的 PRD 或交互稿时，按该快照中的文件 ID、修订和 `snapshotId` [读取正文](../../specflow/references/api/read-resource-text.md)。没有 PRD 时，已确认的需求、验收和说明足以判定即可生成。
2. [读取业务模块](../../specflow/references/api/list-business-modules.md)，[分页读取同需求全部用例](../../specflow/references/api/query-test-cases.md)，含启用、停用，按需 [读取详情](../../specflow/references/api/get-test-case.md) 比较覆盖与步骤。停用项不算有效覆盖，旧用例不能自动恢复或复制。仅分析到此输出结论，以下模块选择只用于生成。
   - **只生成草稿**：复用已明确的模块范围，需要补充时只问尚不明确的部分。新模块以候选名称写入草稿，跳过平台模块保存。
   - **正式生成**：首次按已确认材料提取业务模块，名称去除首尾空格后去重，每项 1～100 字符，每需求最多 100 项。结合已有模块展示候选，供用户增补、修订候选名称和选择；支持多选控件时接受空格切换，否则用编号确认。首次必须明确确认并选定有效模块。增量生成沿用适用的已有模块，只就新增模块确认。只对确认的新模块调用[批量保存](../../specflow/references/api/add-business-modules.md)，随后回读实际模块 ID、集合版本和来源版本。快照未变时复用已读正文。
3. 按业务模块生成候选：标题、priority、method、前置条件、步骤 action/expected、本人指派及来源版本。每条新增用例填写 `basisText`（最多 300 字），写清采用的资料位置或已确认的澄清项，以及决定预期的具体规则。例如「登录 PRD §2.3：连续输错密码 5 次后锁定 15 分钟」。执行依赖的账号、设备或环境限制写入前置条件。覆盖实际涉及的正常、拒绝、权限、状态及边界场景。每步预期须可观察、可判定。列出新建/更新/保留及去重理由，不自行删除或停用旧用例。
4. 只生成草稿时交付清单、逐条依据和完整步骤，在此结束。正式生成时展示实际新增与修改的用例清单，确认后保存。提交前复核当前 `snapshotId`、三项来源版本及涉及更新的用例版本；同一快照的正文可复用。发生变化先保留草稿、说明差异，重新确认受影响的内容。新增项按 [创建用例](../../specflow/references/api/create-test-case.md)，带确认时的 `snapshotId`、`basisText` 和模块查询的 sourceVersion/prdVersion/version。更新项按 [更新用例](../../specflow/references/api/update-test-case.md)，使用原 ID、已确认的 version 和实际变更字段，保留原 stepId。逐项顺序提交，每项用独立稳定键，记录已成功 ID，后项失败不重复前项。更新接口原子保护用例版本，来源一致性由提交前复核保障。保存后按 ID 回读核对，结束生成流程。
