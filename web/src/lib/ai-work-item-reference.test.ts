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
    { type: 'requirement', action: '规划增量任务' },
    { type: 'task', action: '执行此任务' },
    { type: 'defect', action: '复现并修复此缺陷' },
    { type: 'test_case', action: '当前不支持 AI 测试执行' },
  ] as const)(
    'routes $type by explicit IDs and action without requiring parent metadata',
    ({ type, action }) => {
      const selected = { ...item, type };
      const text = buildAiWorkItemRequest(selected);
      expect(reference(text)).toEqual(selected);
      if (type !== 'test_case')
        expect(text).toContain(`specflow-${type === 'requirement' ? 'plan' : type} Skill`);
      expect(text).toContain(action);
      expect(text).not.toContain('http');
      expect(text).not.toContain('requirementId');
      expect(text).not.toContain('AIFlow 引用');
      expect(text.length).toBeLessThan(360);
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
