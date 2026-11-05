import { Badge } from '@/components/ui/badge';
import type { TestCase } from './schemas';

export const resultLabels: Record<string, string> = {
  not_run: '未执行',
  running: '执行中',
  passed: '通过',
  failed: '失败',
  blocked: '阻塞',
  skipped: '跳过',
  interrupted: '已中断',
};
export function TestResultBadges({
  testCase,
}: {
  testCase: Pick<
    TestCase,
    'humanResult' | 'aiResult' | 'openClarifications' | 'resultDisagreement'
  >;
}) {
  const { humanResult, aiResult } = testCase;
  return (
    <div className="flex flex-wrap items-center gap-2" aria-live="polite">
      {(
        [
          ['人工', humanResult],
          ['AI', aiResult],
        ] as const
      ).map(([channel, result]) => (
        <Badge
          key={channel}
          variant={result?.current && result.status === 'failed' ? 'destructive' : 'outline'}
        >
          {channel}：{resultLabels[result?.status ?? 'not_run'] ?? result?.status}
          {result && !result.current ? '（历史）' : ''}
        </Badge>
      ))}
      {testCase.resultDisagreement && <Badge variant="destructive">结果不一致</Badge>}
      {humanResult?.current &&
        aiResult?.current &&
        humanResult.contextHash !== aiResult.contextHash && (
          <Badge variant="secondary">上下文不同，不比较</Badge>
        )}
      {testCase.openClarifications > 0 && (
        <Badge variant="secondary">待澄清 {testCase.openClarifications}</Badge>
      )}
    </div>
  );
}
