export type AiWorkItemReference = {
  tenantId: string;
  projectId: string;
  type: 'requirement' | 'task' | 'defect' | 'test_case';
  id: string;
};

const instructions: Record<AiWorkItemReference['type'], string> = {
  requirement:
    '请使用 specflow Skill，读取此需求，按我的目标进入需求分析/资料维护、任务拆解或测试用例生成；目标未明确时先让我选择。语义或逻辑不明必须停止确认，具体内容确认后再写入。',
  task: '请使用 specflow-task Skill，执行此任务，完成开发和相应验证。交付后等待我确认，再将任务标记完成。',
  defect:
    '请使用 specflow-defect Skill，复现并修复此缺陷：直接读取详情、按线索定位根因并做最小充分验证，无需重复选择项目或确认开始。语义或逻辑不明必须停止确认；展示修复与证据，经我确认后精简回写，缺陷由网页人工复测关闭。',
  test_case:
    '请使用 specflow-test Skill，读取并执行此用例。语义或逻辑不明时停止并确认；按真实执行情况简短回写，不把未执行或阻塞记为通过。',
};

const requirementInstructions = {
  plan_tasks:
    '请使用 specflow-plan Skill，读取此需求及采用资料，核对已有任务后拆解增量任务；语义或逻辑不明必须停止确认，展示具体清单并确认后再保存，不自动执行任务。',
  generate_modules:
    '请使用 specflow-prd Skill，仅分析此需求及采用资料的业务模块，核对已有模块后展示增量清单；语义或逻辑不明必须停止确认，确认后保存模块，不自动生成其他产物。',
  generate_cases:
    '请使用 specflow-test Skill，读取此需求及采用资料，核对已有用例后生成增量用例；语义或逻辑不明必须停止确认，展示完整清单并确认后再保存，不自动执行用例。',
} as const;
export type RequirementAiIntent = keyof typeof requirementInstructions;

export function buildAiWorkItemRequest(
  item: AiWorkItemReference,
  intent?: RequirementAiIntent,
): string {
  // Copy only the locator; names, parents and current versions come from SpecFlow REST.
  const reference = {
    tenantId: item.tenantId,
    projectId: item.projectId,
    type: item.type,
    id: item.id,
  };
  const instruction =
    item.type === 'requirement' && intent
      ? requirementInstructions[intent]
      : instructions[item.type];
  return [instruction, '', JSON.stringify(reference, null, 2)].join('\n');
}
