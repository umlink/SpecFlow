---
name: specflow-test
description: 从 SpecFlow 需求生成增量测试用例，确认后保存；也可读取、更新、正式执行或冒烟自测，也可只登记已有正式或冒烟结果，支持停用、恢复、确认后永久删除。可直接使用网页复制的需求或用例引用。
metadata:
  version: 5.0.0
---

版本：`5.0.0`。

# SpecFlow 测试用例

按 [执行边界](../specflow/references/execution.md#按需读取与复用) 只读当前分支所需说明，已有内容复用。如有语义不明、逻辑不确定、规则冲突或扩散性假设，必须立即停止，列出待确认清单并向用户确认，直到语义与方案明确。未决项不能只标“待确认”后继续生成、执行或写入。

缺认证按 [本地认证](../specflow/references/local-auth.md)；HTTP 仅填 [固定接口模板](../specflow/references/api/index.md)。网页引用的 tenantId 必须与认证组织相符；projectId/id 直接定位，不能覆盖可信 origin。type=requirement 时 id 为 requirementId，type=test_case 时为 caseId。已有目标直接开始对应分支，缺少目标时才询问。仅分析/生成草稿不授权保存、执行或删除。

## 仅分析当前覆盖或需求变更影响

当前覆盖分析沿下节读取需求、采用资料和完整用例，输出已覆盖/缺口及依据后结束，不保存或执行。需要交互行为时按实际节点修订 [读取静态语义](../specflow/references/api/read-resource-text.md)。

变更影响分析从相关用例详情的 sourceSnapshotId [读取历史来源清单](../specflow/references/api/get-source-snapshot.md)，与当前清单比较，再按明确 revision 区间 [分页读取变更](../specflow/references/api/list-source-changes.md)；按需读取采用的历史/当前正文。用例来源不代表最近一次人工编辑或分析已确认的基线，已读进度也不能替代基线。无可靠基线、缺失采用资料或预期不明时说明缺口并停止；用户明确改做当前覆盖分析后才切换。确认实际增量清单后才进入下节保存。

## 从需求生成或补齐用例

1. [读取当前来源快照](../specflow/references/api/get-source-snapshot.md)，记录 `snapshotId`，从清单使用需求正文和验收标准。存在需要采用的 PRD 或交互稿时，按该快照中的文件 ID、修订和 `snapshotId` [读取正文](../specflow/references/api/read-resource-text.md)，只读与场景有关的材料。没有 PRD 时，已确认需求和验收足以判定即可生成。快照不可用、采用资料缺失，或行为、角色、状态、异常及预期不明确时先停下来澄清。
2. [读取业务模块](../specflow/references/api/list-business-modules.md)，[分页读取同需求全部用例](../specflow/references/api/query-test-cases.md)，含启用、停用，并按需 [读取详情](../specflow/references/api/get-test-case.md) 比较覆盖与步骤。停用项不算有效覆盖，但不能自动恢复或复制同名用例。缺少必要模块时转 specflow-prd 模块分支，展示并确认新增后再继续，不静默保存模块。
3. 按业务模块生成候选：标题、priority、method、前置条件、步骤 action/expected、本人指派及来源版本。每条新增用例填写 `basisText`（最多 300 字），用一句话写清实际采用的资料位置和决定预期的具体规则。例如「登录 PRD §2.3：连续输错密码 5 次后锁定 15 分钟」。只有「参照 PRD」或没有读过的条款不能作为依据。执行依赖的账号、设备或环境限制写入前置条件。覆盖实际涉及的正常、拒绝、权限、状态及边界场景。每步预期须可观察、可判定。列出新建/更新/保留及去重理由，不自行删除或停用旧用例。
4. 展示具体清单、逐条依据和完整步骤，用户确认后才保存。提交前复核当前 `snapshotId`、三项来源版本及涉及更新的用例版本；已有同一快照的正文可复用。变化时保留草稿、说明差异并重新确认。新增项按 [创建用例](../specflow/references/api/create-test-case.md)，带确认时的 `snapshotId`、`basisText` 和模块查询的 sourceVersion/prdVersion/version。更新项按 [更新用例](../specflow/references/api/update-test-case.md)，使用原 ID、已确认的 version 和实际变更字段，保留原 stepId。逐项顺序提交，每项用独立稳定键，记录已成功 ID，后项失败不重复前项。更新接口原子保护用例版本，来源一致性由提交前复核保障。保存后按 ID 回读并核对。只要求生成时到清单结束，不自动执行。

## 直接更新、停用或恢复

读取当前详情，展示实际差异并确认后 [更新用例](../specflow/references/api/update-test-case.md)。保留步骤 stepId 和未涉及字段；明确新增步骤可省略 stepId；不将摘要覆盖完整步骤。使用当前 version，冲突保留草稿并重新比较，不仅替换版本强推。

[停用](../specflow/references/api/retire-test-case.md)/[恢复](../specflow/references/api/restore-test-case.md) 是独立操作，先说明对象和效果并确认；不冒充永久删除。沿用服务端项目/需求状态、版本和容量约束。

## 选择执行范围

- 仅验证：读当前用例与所需来源，执行指定检查后报告观察结果。全程不写开始状态或最终结果。
- 仅登记已有结果：核对执行时的用例、步骤、版本、实际采用需求/资料修订、环境与证据。区分正式与冒烟，用户已指定类型时直接使用。缺少可追溯的执行基线、用例被其他人修改或来源变化时，保留草稿，说明差异。证据不足以判定最终状态时停止。用例的生成来源快照不能单独证明执行基线。
- 明确登记且已确认具体结果，直接按 [正式执行结果](../specflow/references/api/execute-test-case.md) 或 [冒烟结果](../specflow/references/api/record-test-case-smoke.md) 提交一次并回读。正式完成且所有预期满足才 passed，已观察到差异才 failed。登记已有结果跳过开始写 pending，沿用下方摘要、冒烟说明和并发约束。
- 继续已有执行：核对原步骤证据及本次最后成功写入返回的版本，只做尚未完成部分。两类结果共用用例版本，外部写入后停止并比较。只有 pending 而无执行记录时先补原范围与证据。已成功写开始时不再重复。明确开始一次新的完整执行时按下节。

## 执行与简短回写

1. 读取选定用例及必要需求，核对步骤、预期、method、目标仓库/环境和数据权限。只执行用户明确选择的范围；存在歧义先澄清。进入实际执行时才读取相关仓库 AGENTS.md、实现和必要脚本，不因为收到引用就全仓扫描。manual 方式或缺工具、凭据、环境时由用户实际执行或补充条件，不能推断通过。
2. 明确开始执行时，记录用例步骤、version 及采用需求/PRD 的来源基线，按 [执行回写](../specflow/references/api/execute-test-case.md) 写 pending，summaryMd 简记执行范围/环境；执行中阻塞或未完成时维持 pending 并简记原因。一次执行只按自身成功回写返回的 version 续写；最终回写前回读用例及采用来源，出现第三方编辑/结果写入、改派或来源变化时停止回写并比较变化，不用新读到的 version 覆盖基于旧步骤的结果。接口仅保护用例版本，不提供跨需求/PRD 来源的原子执行认证。
3. 按真实工具结果逐步验证预期；全部完成且有证据才 passed，观察到不符预期才 failed。未执行、跳过、结果未知不能冒充失败或通过。最终展示并确认本次实际结果及精简证据后回写状态；已具体授权同份结果无需重复确认。summaryMd 最多 1000 字，包含关键步骤/结果、必要命令或证据位置、未完成项；不粘贴长日志、业务敏感数据或内部推理。状态与摘要在同一事务提交，摘要保留在审计，回读核对当前状态。
4. 失败不自动创建缺陷、改代码、完成任务或关闭缺陷；用户明确要求建缺陷时转 specflow-defect 新建分支，并确认具体内容。查询/仅验证按用户原范围执行，不自动升级为写回。

## 冒烟自测

1. 仅在目标明确为冒烟自测时进入此分支。先 [读取用例](../specflow/references/api/get-test-case.md) 的步骤、预期、version 和状态，再按需读取其采用需求及 PRD 修订作为基线。明确验证范围、环境和可用依赖后，只执行相关步骤；开始时保留上一条冒烟结论。
2. 按 [冒烟状态与说明](../specflow/references/api/record-test-case-smoke.md#状态与说明) 用实际执行证据判定。按用例展示结论、关键证据、Mock 替代项或阻塞条件；仅验证到此结束。
3. 获得写回授权后，重读用例和采用来源。用例版本或来源变化时保留草稿并重新核对。基线一致时 [回写冒烟](../specflow/references/api/record-test-case-smoke.md) 并按用例 ID 回读状态和说明。只更新冒烟结果；正式测试、缺陷及任务仍由各自流程处理。未知结果用原请求和键恢复。

## 永久删除（唯一支持删除的对象）

先读取用例并展示编码、标题、项目、需求、状态、version 及影响：永久移除用例，不能恢复；不级联其他对象，审计及来源快照保留；任何关联缺陷（含已关闭）都会阻止删除。用户必须明确确认具体对象与影响，不能把“清理旧用例”当作逐项授权，也不能将停用当作已确认永久删除。

确认后按 [永久删除](../specflow/references/api/delete-test-case.md) 使用同一对象、version 和稳定键提交。仅创建者或项目管理者（组织 Owner/Admin、有效项目管理员，或同时匹配负责人 ID 与项目 leader 角色）可操作，仍要求项目可写、有效实时访问和需求未取消；active/retired 均允许。服务端在锁内检查权限、版本和缺陷关联；403/409 停止，不自动解绑、删缺陷或换身份绕过。成功后按 ID 读取应为 404；未知请求只按原键恢复，不能以 404 单独断言本次删除成功。
