import { Badge } from '@/components/ui/badge';
import type { TestCaseSmokeStatus } from './schemas';

export const smokeStatusLabels = {
  pending: '待冒烟',
  passed: '自测通过',
  mock_passed: 'Mock 通过',
  failed: '自测失败',
  blocked: '验证受阻',
} satisfies Record<TestCaseSmokeStatus, string>;

export function TestCaseSmokeBadge({ status }: { status: TestCaseSmokeStatus }) {
  return (
    <Badge variant={status === 'failed' ? 'destructive' : 'secondary'}>
      {smokeStatusLabels[status]}
    </Badge>
  );
}
export const executionStatusLabels = { pending: '待执行', passed: '测试通过', failed: '测试失败' };
export function TestCaseStatus({ status }: { status: keyof typeof executionStatusLabels }) {
  return (
    <Badge variant={status === 'failed' ? 'destructive' : 'secondary'}>
      {executionStatusLabels[status]}
    </Badge>
  );
}
