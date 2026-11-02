export type AiWorkItemReference = {
  tenantId: string;
  projectId: string;
  type: 'task' | 'defect' | 'test_case';
  id: string;
};

const actions = {
  task: '执行此任务，完成开发和相应验证。',
  defect: '复现并修复此缺陷，完成回归验证。',
  test_case: '执行此测试用例，按实际观察记录 AI 测试结果。',
};

export function buildAiWorkItemRequest(item: AiWorkItemReference): string {
  // Copy only the locator; names, parents and current versions come from MCP.
  const reference = {
    tenantId: item.tenantId,
    projectId: item.projectId,
    type: item.type,
    id: item.id,
  };
  return [
    `请使用 aiflow-development Skill，${actions[item.type]}`,
    '',
    JSON.stringify(reference, null, 2),
  ].join('\n');
}
