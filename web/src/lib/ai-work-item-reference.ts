export type AiWorkItemReference = {
  tenantId: string;
  projectId: string;
  type: 'requirement' | 'task' | 'defect' | 'test_case';
  id: string;
};

const instructions: Record<AiWorkItemReference['type'], string> = {
  requirement:
    '请使用 specflow Skill，读取此需求，按我的目标选择任务拆解或测试用例生成；目标未明确时先让我选择。发现语义或逻辑不明必须停下来确认，展示清单并确认后再写入。',
  task: '请使用 specflow-task Skill，执行此任务，完成开发和相应验证。交付后等待我确认，再将任务标记完成。',
  defect:
    '请使用 specflow-defect Skill，复现并修复此缺陷：直接读取详情、按线索定位根因并做最小充分验证，无需重复选择项目或确认开始。语义或逻辑不明必须停止确认；展示修复与证据，经我确认后精简回写，缺陷由网页人工复测关闭。',
  test_case:
    '请使用 specflow-test Skill，读取并执行此用例。语义或逻辑不明时停止并确认；按真实执行情况简短回写，不把未执行或阻塞记为通过。',
};

export function buildAiWorkItemRequest(item: AiWorkItemReference): string {
  // Copy only the locator; names, parents and current versions come from SpecFlow REST.
  const reference = {
    tenantId: item.tenantId,
    projectId: item.projectId,
    type: item.type,
    id: item.id,
  };
  return [instructions[item.type], '', JSON.stringify(reference, null, 2)].join('\n');
}
