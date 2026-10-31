import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { getIterationVelocity } from './api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';

export function VelocityChart({ tenantId, projectId }: { tenantId: string; projectId: string }) {
  const query = useQuery({
    queryKey: ['tenant', tenantId, 'project', projectId, 'iterations', 'velocity'],
    queryFn: ({ signal }) => getIterationVelocity(tenantId, projectId, signal),
    gcTime: 0,
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>迭代速度</CardTitle>
        <CardDescription>
          最近 12
          个迭代的完成任务数；每个迭代使用最新关闭快照，重开期间保留上次快照。单位为任务数，不能用作工时或交付承诺。
        </CardDescription>
      </CardHeader>
      <CardContent>
        {query.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : query.isError ? (
          <Alert variant="destructive">
            <AlertDescription>速度数据加载失败，请稍后刷新。</AlertDescription>
          </Alert>
        ) : query.data.items.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            迭代关闭后将在这里展示速度趋势。
          </p>
        ) : (
          <>
            <div className="h-52 w-full" role="img" aria-label="迭代速度图：每迭代完成任务数">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={query.data.items} margin={{ left: -20, right: 8 }}>
                  <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
                  <XAxis dataKey="code" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip
                    formatter={(value) => [value, '完成任务']}
                    contentStyle={{
                      backgroundColor: 'var(--popover)',
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                    }}
                  />
                  <Bar
                    dataKey="completedCount"
                    fill="var(--chart-1)"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={64}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <table className="sr-only">
              <caption>迭代速度快照</caption>
              <thead>
                <tr>
                  <th>迭代</th>
                  <th>关闭次数</th>
                  <th>完成任务数</th>
                </tr>
              </thead>
              <tbody>
                {query.data.items.map((item) => (
                  <tr key={item.iterationId}>
                    <th>{item.name}</th>
                    <td>{item.closeSeq}</td>
                    <td>{item.completedCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </CardContent>
    </Card>
  );
}
