import { Badge } from '@/components/ui/badge';
export const executionStatusLabels = { pending: '待执行', passed: '测试通过', failed: '测试失败' };
export function TestCaseStatus({ status }: { status: keyof typeof executionStatusLabels }) {
  return (
    <Badge variant={status === 'failed' ? 'destructive' : 'secondary'}>
      {executionStatusLabels[status]}
    </Badge>
  );
}
