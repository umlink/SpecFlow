import { useQuery } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { aiFeatureLabels } from './schemas';
import { aiUsageQuery } from './queries';

const featureLabels: Record<string, string> = {
  ...aiFeatureLabels,
  connection_test: '连接测试',
};
function formatTokens(value: string): string {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? new Intl.NumberFormat('zh-CN').format(parsed) : value;
}
function currentMonth(): string {
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit' })
    .format(new Date())
    .slice(0, 7);
}
export function AiUsagePanel({ tenantId }: { tenantId: string }) {
  const query = useQuery(aiUsageQuery(tenantId, currentMonth()));
  if (query.isPending) return <Skeleton className="h-48 w-full rounded-xl" />;
  if (query.isError)
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>用量加载失败</AlertTitle>
        <AlertDescription>
          {query.error instanceof ApiError ? query.error.message : '请稍后重试。'}
        </AlertDescription>
      </Alert>
    );
  const usage = query.data;
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>{usage.month} 用量</CardTitle>
          <CardDescription>
            月度上限 {formatTokens(String(usage.monthlyQuota))} token · 本月已用{' '}
            {formatTokens(usage.organizationTotalTokens)} · 预计剩余{' '}
            {formatTokens(usage.remainingTokens)}。在途请求可能超出上限，配额不是金额硬封顶。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-hidden rounded-xl ring-1 ring-border">
            <div className="grid grid-cols-[120px_repeat(4,minmax(0,1fr))] gap-3 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <span>能力</span>
              <span>调用 / 尝试</span>
              <span>成功率</span>
              <span>实际 token</span>
              <span>估算 token</span>
            </div>
            <div className="divide-y">
              {usage.items.map((row) => (
                <div
                  key={row.feature}
                  className="grid grid-cols-[120px_repeat(4,minmax(0,1fr))] items-center gap-3 px-3 py-2 text-sm"
                >
                  <span>{featureLabels[row.feature] ?? row.feature}</span>
                  <span className="tabular-nums text-xs text-muted-foreground">
                    {row.callCount} / {row.attemptCount}
                  </span>
                  <span className="tabular-nums text-xs text-muted-foreground">
                    {row.successRate === null ? '—' : `${Math.round(row.successRate * 100)}%`}
                  </span>
                  <span className="tabular-nums text-xs">{formatTokens(row.totalTokens)}</span>
                  <span className="tabular-nums text-xs text-muted-foreground">
                    {formatTokens(row.estimatedTokens)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
