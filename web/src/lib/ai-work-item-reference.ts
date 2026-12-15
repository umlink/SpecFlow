export type AiWorkItemReference = {
  tenantId: string;
  projectId: string;
  type: 'requirement' | 'task' | 'defect' | 'test_case';
  id: string;
};

// Only the chosen intent and locator leave the page. Rules and current data come from SpecFlow.
const instructions = {
  analyze_requirement: ['分析需求', '只分析此需求的范围、验收和待明确项，不修改资料。'],
  update_prd: ['完善需求与 PRD', '完善此需求和 PRD，展示差异，经我确认后保存。'],
  clarify: ['处理待明确事项', '逐项复核待明确事项，经我确认具体结论后登记。'],
  plan_tasks: ['拆解开发任务', '拆解增量任务，确认清单后导入，不自动开发。'],
  develop_requirement: [
    '自动开发整个需求',
    '自动开发此需求至完成，导入必要任务，验证并复核后回写本人任务，最终审查整个需求。',
  ],
  generate_cases: ['生成测试用例', '生成增量测试用例，确认模块和用例清单后保存，不执行用例。'],
  analyze_task: ['分析实现方案', '只分析此任务的实现方案，不改代码、不写平台。'],
  execute_task: ['执行开发', '开发此任务，验证和交付复核通过后回写完成。'],
  resume_task: ['继续开发', '接续此任务已授权的开发，先核对已有进度和未决请求。'],
  verify_task: ['验证当前实现', '仅验证此任务的实现，不改代码、不写平台。'],
  analyze_defect: ['分析缺陷原因', '只分析此缺陷的原因，不改代码、不写平台。'],
  fix_defect: ['复现并修复', '复现并修复此缺陷，验证后展示证据，经我确认再回写。'],
  verify_defect: ['验证修复结果', '仅验证此缺陷的修复结果，不改代码、不写平台。'],
  review_fix: ['审查修复质量', '只读审查此缺陷的修复证据，不运行测试、不回写。'],
  review_delivery: ['审查交付', '只读审查此对象的交付证据，不运行测试、不回写。'],
  smoke_test: ['冒烟自测', '执行此用例的冒烟自测，确认后只回写冒烟状态。'],
  reference: ['仅复制对象引用', ''],
} as const;

export type AiWorkItemIntent = keyof typeof instructions;
export type AiShortcut = 'clarify';

export function aiMenuActions(
  type: AiWorkItemReference['type'],
  canExecute: boolean,
  continuing: boolean,
  caseGenerationOnly = false,
): AiWorkItemIntent[] {
  switch (type) {
    case 'requirement':
      if (!canExecute) return ['analyze_requirement', 'review_delivery'];
      if (caseGenerationOnly) return ['generate_cases'];
      return [
        'analyze_requirement',
        'update_prd',
        'clarify',
        'plan_tasks',
        'develop_requirement',
        'generate_cases',
        'review_delivery',
      ];
    case 'task': {
      const actions: AiWorkItemIntent[] = ['analyze_task'];
      if (canExecute) actions.push(continuing ? 'resume_task' : 'execute_task');
      return [...actions, 'verify_task', 'review_delivery'];
    }
    case 'defect':
      if (!canExecute) return ['analyze_defect', 'verify_defect', 'review_fix'];
      return ['analyze_defect', 'fix_defect', 'verify_defect', 'review_fix'];
    case 'test_case':
      return canExecute ? ['smoke_test'] : [];
  }
}

export function aiActionLabel(intent: AiWorkItemIntent) {
  return instructions[intent][0];
}

export function buildAiWorkItemRequest(
  item: AiWorkItemReference,
  intent: AiWorkItemIntent,
): string {
  const { tenantId, projectId, type, id } = item;
  const reference = JSON.stringify({ tenantId, projectId, type, id }, null, 2);
  if (intent === 'reference') return reference;
  return `$specflow ${instructions[intent][1]}\n\n${reference}`;
}
