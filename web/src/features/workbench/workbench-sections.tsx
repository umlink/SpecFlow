import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import type { WorkbenchOverview as WorkbenchOverviewData } from './schemas';

export function WorkbenchOverview({
  data,
  requirementsTotal,
}: {
  data?: WorkbenchOverviewData;
  requirementsTotal: number | null;
}) {
  const metrics = [
    { label: '我的未完成', value: data?.allTasksTotal, caption: '覆盖所有截止日期' },
    {
      label: '已逾期',
      value: data?.groups.overdue.count,
      caption: '优先关注交付进度',
      warning: true,
    },
    { label: '今日到期', value: data?.groups.today.count, caption: '按组织时区计算' },
    {
      label: '我的需求',
      value: requirementsTotal ?? (data ? '—' : undefined),
      caption: '我当前负责的有效需求',
    },
  ];
  return (
    <section
      aria-label="我的工作概况"
      className="grid grid-cols-2 gap-y-6 border-b pb-7 sm:grid-cols-4"
    >
      {metrics.map((metric, index) => (
        <div
          key={metric.label}
          className={cn(
            'min-w-0',
            index % 2 === 1 && 'border-l pl-5',
            index > 0 && 'sm:border-l sm:pl-6',
            index < 3 && 'pr-3',
          )}
        >
          <p className="text-[13px] font-semibold text-foreground">{metric.label}</p>
          <div
            className={cn(
              'mt-2 text-3xl font-semibold tracking-tight tabular-nums',
              metric.warning &&
                typeof metric.value === 'number' &&
                metric.value > 0 &&
                'text-destructive',
            )}
          >
            {metric.value === undefined ? (
              <Skeleton className="h-9 w-12" />
            ) : (
              <>
                {metric.value}
                <span className="ml-1.5 text-xs font-normal tracking-normal text-muted-foreground">
                  项
                </span>
              </>
            )}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{metric.caption}</p>
        </div>
      ))}
    </section>
  );
}
