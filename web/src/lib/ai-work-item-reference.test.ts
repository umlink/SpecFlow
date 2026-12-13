import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildAiWorkItemRequest, type AiWorkItemReference } from './ai-work-item-reference';

const referenceSchema = z.strictObject({
  tenantId: z.uuid(),
  projectId: z.uuid(),
  type: z.enum(['requirement', 'task', 'defect', 'test_case']),
  id: z.uuid(),
});
const item: AiWorkItemReference = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  projectId: '00000000-0000-4000-8000-000000000010',
  type: 'task',
  id: '00000000-0000-4000-8000-000000000080',
};
function reference(text: string) {
  const start = text.indexOf('{');
  if (start < 0) throw new Error('missing JSON reference');
  const raw: unknown = JSON.parse(text.slice(start));
  return referenceSchema.parse(raw);
}
describe('structured AI work item request', () => {
  it.each([
    ['task', 'execute_task', '开发此任务'],
    ['task', 'resume_task', '接续'],
    ['task', 'verify_task', '仅验证'],
    ['defect', 'fix_defect', '经我确认'],
    ['defect', 'review_fix', '只读'],
    ['requirement', 'review_delivery', '只读'],
    ['requirement', 'develop_requirement', '自动开发'],
    ['requirement', 'plan_tasks', '确认清单'],
    ['requirement', 'generate_cases', '不执行用例'],
    ['requirement', 'clarify', '确认具体结论'],
    ['test_case', 'smoke_test', '只回写冒烟'],
  ] as const)('copies %s %s through the single entry', (type, intent, action) => {
    const selected = { ...item, type };
    const text = buildAiWorkItemRequest(selected, intent);
    expect(text.startsWith('$specflow ')).toBe(true);
    expect(text).toContain(action);
    expect(reference(text)).toEqual(selected);
    expect(text).not.toContain('http');
  });
  it('keeps the locator alone free of execution instructions', () => {
    const raw: unknown = JSON.parse(buildAiWorkItemRequest(item, 'reference'));
    expect(referenceSchema.parse(raw)).toEqual(item);
  });
  it('copies only the four allowlisted fields even when the source contains additional metadata', () => {
    const source = {
      ...item,
      title: '名称\n包含换行',
      requirementId: 'unused',
      token: 'must-not-copy',
      origin: 'https://must-not-copy.example.test',
    };
    const text = buildAiWorkItemRequest(source, 'execute_task');
    expect(reference(text)).toEqual(item);
    expect(text).not.toContain(source.title);
    expect(text).not.toContain(source.token);
    expect(text).not.toContain(source.origin);
  });
});
