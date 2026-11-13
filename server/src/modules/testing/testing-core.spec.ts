import { describe, expect, it } from 'vitest';
import { normalizeTestCaseSteps, testCaseCreate } from './dto/testing.dto.js';
import { BusinessError } from '../../common/errors/business-error.js';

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
      businessModuleId: '01900000-0000-7000-8000-000000000001',
      title: ' 登录成功 ',
      method: 'manual',
      steps: [{ action: '输入错误密码', expected: '提示错误且不跳转' }],
    });
    expect(parsed.title).toBe('登录成功');
    expect(parsed.priority).toBe('P2');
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
