export type AiWorkItemReference = {
  tenantId: string;
  projectId: string;
  type: 'requirement' | 'task' | 'defect' | 'test_case';
  id: string;
};

type AiInstruction = { instruction: string; hint: string };

// AI 复制指令与悬停提示统一在此维护；hint 只说明 skill 和目标，不包含定位 JSON。
const instructions: Record<AiWorkItemReference['type'], AiInstruction> = {
  requirement: {
    instruction:
      '请使用 specflow Skill，读取此需求，按我的目标进入需求分析/资料维护、任务拆解或测试用例生成，也可审查交付；目标不明时先让我选择。未决项只暂停相关步骤，具体内容确认后再写入。',
    hint: '使用 specflow 读取此需求，先确认本次处理目标。',
  },
  task: {
    instruction:
      '请使用 specflow-task Skill，执行此任务，完成开发和相应验证。按 specflow-review 复核验收证据，具备交付条件后直接将任务标记完成。',
    hint: '使用 specflow-task 开发并验证此任务。',
  },
  defect: {
    instruction:
      '请使用 specflow-defect Skill，复现并修复此缺陷。直接读取详情，确认本人可处理后定位根因并验证；只读或规则不明时停止执行。展示修复与证据，经我确认后回写，缺陷由网页人工复测关闭。',
    hint: '使用 specflow-defect 复现并修复此缺陷。',
  },
  test_case: {
    instruction:
      '请使用 specflow-test Skill，读取此用例并执行正式测试。语义或逻辑不明时停止并确认；按真实证据判定结果，确认后只回写正式测试状态和摘要。',
    hint: '使用 specflow-test 执行此用例的正式测试。',
  },
};

const requirementInstructions = {
  clarify: {
    instruction:
      '请使用 specflow-prd Skill 读取此需求的待明确清单并逐项复核。经我确认具体结论后登记说明，仅在必要且已确认时修改需求或采用的 PRD。提交后回读确认结果。',
    hint: '使用 specflow-prd 处理需求待明确项。',
  },
  plan_tasks: {
    instruction:
      '请使用 specflow-plan Skill，读取此需求及采用资料，核对已有任务后拆解增量任务；未决项只暂停相关任务，展示具体清单并确认后再保存，列出可执行任务供我单选、多选、全选或结束。',
    hint: '使用 specflow-plan 拆解此需求的增量任务。',
  },
  generate_cases: {
    instruction:
      '请使用 specflow-test Skill，读取此需求及采用资料，核对已有模块和用例并去重。首次确认模块范围，增量只确认新增模块。展示实际新增和修改的用例，确认后保存。未决项只暂停相关场景，不自动执行用例。',
    hint: '使用 specflow-test 为此需求生成增量测试用例。',
  },
} as const;
export type RequirementAiIntent = keyof typeof requirementInstructions;
export type AiWorkItemIntent = RequirementAiIntent | 'smoke_test' | 'review_delivery';

const reviewInstruction: AiInstruction = {
  instruction:
    '请使用 specflow-review Skill 只读审查此对象。逐项对照验收标准、相关实现和可见验证证据，给出交付结论、缺口和下一步，不回写平台。',
  hint: '使用 specflow-review 对照验收标准检查交付证据。',
};

const smokeInstruction: AiInstruction = {
  instruction:
    '请使用 specflow-test Skill 对此用例执行冒烟自测。按实际验证证据给出冒烟结论和必要说明，确认后只回写冒烟状态。',
  hint: '使用 specflow-test 执行此用例的冒烟自测。',
};

function getInstruction(item: AiWorkItemReference, intent?: AiWorkItemIntent): AiInstruction {
  if (intent === 'review_delivery') return reviewInstruction;
  if (item.type === 'test_case' && intent === 'smoke_test') return smokeInstruction;
  return item.type === 'requirement' && intent && intent !== 'smoke_test'
    ? requirementInstructions[intent]
    : instructions[item.type];
}

export function getAiWorkItemHint(item: AiWorkItemReference, intent?: AiWorkItemIntent): string {
  return getInstruction(item, intent).hint;
}

export function buildAiWorkItemRequest(
  item: AiWorkItemReference,
  intent?: AiWorkItemIntent,
): string {
  // Copy only the locator; names, parents and current versions come from SpecFlow REST.
  const reference = {
    tenantId: item.tenantId,
    projectId: item.projectId,
    type: item.type,
    id: item.id,
  };
  const selected = getInstruction(item, intent);
  const scopeHint =
    '如我另有本次范围（仅分析、仅验证、仅回写或继续某一步），优先执行该范围，到指定步骤即停止。';
  const prompt =
    selected === reviewInstruction
      ? selected.instruction
      : [selected.instruction, scopeHint].join('\n');
  return [prompt, JSON.stringify(reference, null, 2)].join('\n\n');
}
