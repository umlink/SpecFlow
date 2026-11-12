export type AiWorkItemReference = {
  tenantId: string;
  projectId: string;
  type: 'requirement' | 'task' | 'defect' | 'test_case';
  id: string;
};

const instructions: Record<AiWorkItemReference['type'], string> = {
  requirement:
    '请使用 specflow-plan Skill，读取此需求和采用的 PRD，分析已有任务覆盖并规划增量任务。先展示方案，确认后再导入，不自动执行代码。',
  task: '请使用 specflow-task Skill，执行此任务，完成开发和相应验证。交付后等待我确认，再将任务标记完成。',
  defect:
    '请使用 specflow-defect Skill，复现并修复此缺陷，完成回归验证。确认后回写修复证据，缺陷由网页人工复测关闭。',
  test_case: '当前不支持 AI 测试执行，MCP 已禁用；请通过网页人工执行此用例。',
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
