import { describe, expect, it } from 'vitest';
import { technicalPlanSourceHash } from './task-technical-plans.service.js';
import { saveTechnicalPlan } from './dto/task-technical-plans.dto.js';
const source = {
  title: 'Task',
  descriptionMd: 'Steps',
  requirementIdRelation: {
    id: 'req',
    title: 'Requirement',
    descriptionMd: 'Goal',
    acceptanceCriteriaMd: 'Acceptance',
    prdVersion: 1,
  },
};
describe('technical plan source fingerprint', () => {
  it('tracks implementation inputs and ignores task workflow metadata', () => {
    const hash = technicalPlanSourceHash(source);
    expect(
      technicalPlanSourceHash({
        ...source,
        ...{ status: 'done', assigneeId: 'other', version: 5 },
      }),
    ).toBe(hash);
    expect(technicalPlanSourceHash({ ...source, title: 'Changed' })).not.toBe(hash);
    expect(
      technicalPlanSourceHash({
        ...source,
        requirementIdRelation: {
          ...source.requirementIdRelation,
          acceptanceCriteriaMd: 'New acceptance',
        },
      }),
    ).not.toBe(hash);
    expect(
      technicalPlanSourceHash({
        ...source,
        requirementIdRelation: { ...source.requirementIdRelation, prdVersion: 2 },
      }),
    ).not.toBe(hash);
    expect(technicalPlanSourceHash({ ...source, requirementIdRelation: null })).not.toBe(hash);
  });
  it('accepts a single Markdown and rejects empty content or extra business fields', () => {
    const body = { version: 0, contextHash: 'a'.repeat(64), bodyMd: '# Plan' };
    expect(saveTechnicalPlan.safeParse(body).success).toBe(true);
    expect(saveTechnicalPlan.safeParse({ ...body, summary: 'Extra' }).success).toBe(false);
    expect(saveTechnicalPlan.safeParse({ ...body, bodyMd: ' ' }).success).toBe(false);
  });
});
