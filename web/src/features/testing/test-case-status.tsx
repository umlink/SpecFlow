import { StatusBadge } from '@/components/business/status-badge';
import type { TestCaseSmokeStatus } from './schemas';

export const smokeStatusLabels = {
  pending: '待冒烟',
  passed: '自测通过',
  mock_passed: 'Mock 通过',
  failed: '自测失败',
  blocked: '验证受阻',
} satisfies Record<TestCaseSmokeStatus, string>;

export function TestCaseSmokeBadge({ status }: { status: TestCaseSmokeStatus }) {
  return <StatusBadge status={status} label={smokeStatusLabels[status]} />;
}
export const executionStatusLabels = { pending: '待执行', passed: '测试通过', failed: '测试失败' };
export function TestCaseStatus({ status }: { status: keyof typeof executionStatusLabels }) {
  return <StatusBadge status={status} label={executionStatusLabels[status]} />;
}
