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
    { type: 'requirement', action: '任务拆解或测试用例生成' },
    { type: 'task', action: '执行此任务' },
    { type: 'defect', action: '复现并修复此缺陷' },
    { type: 'test_case', action: '执行正式测试' },
  ] as const)(
    'routes $type by explicit IDs and action without requiring parent metadata',
    ({ type, action }) => {
      const selected = { ...item, type };
      const text = buildAiWorkItemRequest(selected);
      expect(reference(text)).toEqual(selected);
      const skill = {
        requirement: 'specflow',
        task: 'specflow-task',
        defect: 'specflow-defect',
        test_case: 'specflow-test',
      }[type];
      expect(text).toContain(`${skill} Skill`);
      expect(text).toContain(action);
      expect(text).toContain('优先执行该范围');
      expect(text).not.toContain('http');
      expect(text).not.toContain('requirementId');
      expect(text).not.toContain('SpecFlow 引用');
      expect(text.length).toBeLessThan(420);
    },
  );
  it.each([
    ['plan_tasks', 'specflow-plan'],
    ['clarify', 'specflow-prd'],
    ['generate_cases', 'specflow-test'],
  ] as const)('copies the explicit %s intent with the same locator', (intent, skill) => {
    const selected = { ...item, type: 'requirement' as const };
    const text = buildAiWorkItemRequest(selected, intent);
    expect(text).toContain(`${skill} Skill`);
    expect(text).toContain('确认');
    expect(reference(text)).toEqual(selected);
  });
  it.each(['task', 'requirement', 'defect', 'test_case'] as const)(
    'keeps explicit review read-only for %s',
    (type) => {
      const selected = { ...item, type };
      const text = buildAiWorkItemRequest(selected, 'review_delivery');
      expect(reference(text)).toEqual(selected);
      expect(text).toContain('specflow-review Skill');
      expect(text).toContain('只读');
      expect(text).toContain('不回写平台');
      expect(text).not.toContain('仅回写');
    },
  );
  it('uses the actual target project and keeps distinct objects distinct', () => {
    const second = {
      ...item,
      projectId: '00000000-0000-4000-8000-000000000099',
      id: '00000000-0000-4000-8000-000000000081',
    };
    expect(reference(buildAiWorkItemRequest(second))).toEqual(second);
    expect(reference(buildAiWorkItemRequest(second))).not.toEqual(
      reference(buildAiWorkItemRequest(item)),
    );
  });
  it('copies an explicit smoke request with the same test case locator', () => {
    const selected = { ...item, type: 'test_case' as const };
    const text = buildAiWorkItemRequest(selected, 'smoke_test');
    expect(text).toContain('确认后只回写冒烟状态');
    expect(reference(text)).toEqual(selected);
  });
  it('waits for an explicit decision before saving a clarification', () => {
    const text = buildAiWorkItemRequest({ ...item, type: 'requirement' }, 'clarify');
    expect(text).toContain('经我确认具体结论后登记说明');
    expect(text).toContain('仅在必要且已确认时修改需求或采用的 PRD');
    expect(text).toContain('回读确认结果');
  });
  it('copies only the four allowlisted fields even when the source contains additional metadata', () => {
    const source = {
      ...item,
      title: '名称\n包含换行',
      requirementId: 'unused',
      token: 'must-not-copy',
      origin: 'https://must-not-copy.example.test',
    };
    const text = buildAiWorkItemRequest(source);
    expect(reference(text)).toEqual(item);
    expect(text).not.toContain(source.title);
    expect(text).not.toContain(source.token);
    expect(text).not.toContain(source.origin);
  });
});
