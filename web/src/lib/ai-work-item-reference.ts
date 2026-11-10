export type AiWorkItemReference = {
  tenantId: string;
  projectId: string;
  type: 'task' | 'defect' | 'test_case';
  id: string;
};

const actions = {
  task: '执行此任务，完成开发和相应验证。',
  defect: '复现并修复此缺陷，完成回归验证。',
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
  return [
    `请使用 SpecFlow Skill，${actions[item.type]}`,
    '',
    JSON.stringify(reference, null, 2),
  ].join('\n');
}
