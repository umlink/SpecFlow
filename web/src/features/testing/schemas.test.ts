import { describe, expect, it } from 'vitest';
import { generationSchema, testCaseAiRequestSchema, contentChangeReadSchema } from './schemas';

describe('test generation source reference contract', () => {
  it('accepts the small change-read response without requiring AI capabilities', () => {
    expect(contentChangeReadSchema.parse({ latestChangeRevision: 2, changeNotice: null })).toEqual({
      latestChangeRevision: 2,
      changeNotice: null,
    });
  });
  const requirementId = '01900000-0000-7000-8000-000000000002';
  const moduleId = '01900000-0000-7000-8000-000000000003';
  const requestId = '01900000-0000-7000-8000-000000000004';
  const output = {
    proposals: [
      {
        proposalId: 'proposal-1',
        operation: 'add',
        businessModuleId: moduleId,
        reason: '覆盖正常流程',
        sourceRefs: [{ kind: 'requirement', id: requirementId, name: '需求概述' }],
        caseDraft: {
          businessModuleId: moduleId,
          title: '创建待办',
          priority: 'P1',
          method: 'manual',
          steps: [{ action: '提交有效待办', expected: '列表显示新建待办' }],
          sourceRefs: [{ kind: 'requirement', id: requirementId, ref: '验收标准第一项' }],
        },
      },
    ],
  };
  it('accepts draft ref fields separately from the named proposal references on start and lookup', () => {
    const started = generationSchema.parse({ requestId, status: 'success', output });
    expect(started.output?.proposals[0]?.caseDraft?.sourceRefs).toEqual(
      output.proposals[0]?.caseDraft.sourceRefs,
    );
    const recovered = testCaseAiRequestSchema.parse({
      requestId,
      phase: 'initial',
      status: 'success',
      errorCode: null,
      confirmedAt: null,
      sourceWarnings: [],
      output,
    });
    expect(recovered.output?.proposals[0]?.caseDraft?.sourceRefs).toEqual(
      output.proposals[0]?.caseDraft.sourceRefs,
    );
  });
});
