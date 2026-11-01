import { describe, expect, it } from 'vitest';
import {
  basisHash,
  requirementContentChanged,
  basisHashInput,
  testingStrategyVersion,
} from './testing-source-revision.js';
import { normalizeTestCaseSteps, testCaseCreate } from './dto/testing.dto.js';
import { BusinessError } from '../../common/errors/business-error.js';

const content = {
  title: '查看进度',
  descriptionMd: '## 背景\n团队成员查看本周进度。',
  acceptanceCriteriaMd: '- 列表按周聚合',
};

describe('requirementContentChanged', () => {
  it('detects relevant content changes only', () => {
    expect(requirementContentChanged(content, content)).toBe(false);
    expect(requirementContentChanged(content, { ...content, descriptionMd: '变了' })).toBe(true);
    expect(requirementContentChanged(content, { ...content, acceptanceCriteriaMd: null })).toBe(
      true,
    );
    expect(requirementContentChanged(content, { ...content, title: '新标题' })).toBe(true);
  });
});

describe('basisHash', () => {
  it('is stable across key order and CRLF, but changes with content', () => {
    const sources = [{ kind: 'requirement', contentRevision: 3 }];
    const a = basisHash(content, sources);
    const b = basisHash(
      { ...content, descriptionMd: content.descriptionMd.replaceAll('\n', '\r\n') },
      sources,
    );
    expect(a).toBe(b);
    expect(a).toHaveLength(64);
    expect(basisHash(content, [{ kind: 'requirement', contentRevision: 4 }])).not.toBe(a);
    expect(
      basisHash(content, [...sources, { kind: 'document', documentId: 'd1', contentRevision: 1 }]),
    ).not.toBe(a);
  });

  it('includes the strategy version in the hash input', () => {
    expect(
      basisHashInput(content, []).includes('"strategyVersion":' + testingStrategyVersion),
    ).toBe(true);
  });
});

describe('normalizeTestCaseSteps', () => {
  it('issues stable stepIds and preserves provided ones', () => {
    const steps = normalizeTestCaseSteps([
      { action: '打开列表', expected: '看到本周聚合数据' },
      { stepId: 's2', action: '点击导出', expected: '下载文件名为 xlsx 的文件' },
    ]);
    expect(steps[0]?.stepId).toBeTruthy();
    expect(steps[1]?.stepId).toBe('s2');
  });

  it('rejects duplicate stepIds', () => {
    expect(() =>
      normalizeTestCaseSteps([
        { stepId: 'a', action: 'x', expected: 'yyyy' },
        { stepId: 'a', action: 'y', expected: 'zzzz' },
      ]),
    ).toThrow(BusinessError);
  });

  it('enforces the 16KiB normalized JSON limit', () => {
    const big = '字'.repeat(9000);
    try {
      normalizeTestCaseSteps([{ action: big, expected: '另一个很长的预期' + big }]);
      expect.unreachable('16KiB limit not enforced');
    } catch (error) {
      expect(error).toBeInstanceOf(BusinessError);
    }
  });
});

describe('testCaseCreate schema', () => {
  it('defaults and validates', () => {
    const parsed = testCaseCreate.parse({
      title: ' 登录成功 ',
      method: 'manual',
      steps: [{ action: '输入错误密码', expected: '提示错误且不跳转' }],
    });
    expect(parsed.title).toBe('登录成功');
    expect(parsed.priority).toBe('P2');
    expect(parsed.reviewedBasisId).toBeNull();
  });

  it('rejects vague expectations', () => {
    expect(() =>
      testCaseCreate.parse({
        title: 't',
        method: 'manual',
        steps: [{ action: '做', expected: '正常' }],
      }),
    ).toThrow();
  });
});
