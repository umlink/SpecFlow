import { ArrowUpRight, Bug, ListTodo, ScrollText } from 'lucide-react';
import { Link } from 'react-router';
import { StatusBadge } from '@/components/business/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { WorkbenchEmpty } from './workbench-feedback';
import { updateLabel } from './workbench-items';
import type {
  DetailTarget,
  WorkbenchDefects as WorkbenchDefectsData,
  WorkbenchOverview as WorkbenchOverviewData,
  WorkbenchRecent as WorkbenchRecentData,
  WorkbenchRequirements as WorkbenchRequirementsData,
} from './schemas';
import { paths } from '@/lib/paths';

export function WorkbenchOverview({
  data,
  requirementsTotal,
}: {
  data: WorkbenchOverviewData;
  requirementsTotal: number | null;
}) {
  const metrics = [
    { label: '我的未完成', value: data.allTasksTotal, caption: '覆盖所有截止日期' },
    {
      label: '已逾期',
      value: data.groups.overdue.count,
      caption: '优先关注交付进度',
      warning: true,
    },
    { label: '今日到期', value: data.groups.today.count, caption: '按组织时区计算' },
    { label: '我的需求', value: requirementsTotal ?? '—', caption: '我当前负责的有效需求' },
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
          <p
            className={cn(
              'mt-2 text-3xl font-semibold tracking-tight tabular-nums',
              metric.warning &&
                typeof metric.value === 'number' &&
                metric.value > 0 &&
                'text-destructive',
            )}
          >
            {metric.value}
            <span className="ml-1.5 text-xs font-normal tracking-normal text-muted-foreground">
              项
            </span>
          </p>
          <p className="mt-2 text-xs text-muted-foreground">{metric.caption}</p>
        </div>
      ))}
    </section>
  );
}

export function WorkbenchRequirements({
  data,
  onOpen,
}: {
  data: WorkbenchRequirementsData;
  onOpen: (target: DetailTarget) => void;
}) {
  return (
    <section aria-label="我的需求" className="min-w-0 space-y-4 border-t pt-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-2">
            <h2 className="text-base font-semibold">我的需求</h2>
            <span className="text-xs text-muted-foreground">{data.total} 项</span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">当前由我负责的有效需求</p>
        </div>
        <span className="text-xs text-muted-foreground">
          显示最近更新的前 {data.items.length} 项
        </span>
      </div>
      <div className="overflow-hidden rounded-xl border">
        {data.items.length ? (
          <ul className="divide-y">
            {data.items.map((item) => (
              <li key={item.id}>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto w-full justify-start rounded-none px-5 py-3.5 text-left font-normal whitespace-normal"
                  onClick={() =>
                    onOpen({ type: 'requirement', id: item.id, project: item.project })
                  }
                >
                  <span className="flex min-w-0 flex-1 items-center gap-5">
                    <span className="flex min-w-0 flex-1 items-start gap-3">
                      <ScrollText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <span className="line-clamp-2 break-words font-medium [overflow-wrap:anywhere]">
                          {item.title}
                        </span>
                        <span className="truncate text-xs text-muted-foreground">
                          {item.code} · {item.project.name}
                        </span>
                      </span>
                    </span>
                    <span className="shrink-0 md:w-[100px]">
                      <StatusBadge
                        status={item.status}
                        label={item.status === 'in_progress' ? '实现中' : undefined}
                      />
                    </span>
                    <ArrowUpRight className="hidden size-4 shrink-0 text-muted-foreground md:block" />
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <WorkbenchEmpty title="暂无负责的需求" description="分配给你的有效需求会显示在这里。" />
        )}
      </div>
    </section>
  );
}

export function WorkbenchRecent({
  data,
  onOpen,
}: {
  data: WorkbenchRecentData;
  onOpen: (target: DetailTarget) => void;
}) {
  return (
    <section aria-label="最近动态" className="min-w-0 space-y-4 border-t pt-7">
      <div>
        <h2 className="text-base font-semibold">最近动态</h2>
        <p className="mt-1 text-xs text-muted-foreground">当前可访问项目的最新更新</p>
      </div>
      {data.recent.length ? (
        <ul className="divide-y">
          {data.recent.map((item) => (
            <li key={`${item.type}:${item.id}`}>
              <Button
                type="button"
                variant="ghost"
                className="h-auto w-full justify-start rounded-md px-2 py-3.5 text-left font-normal whitespace-normal"
                onClick={() => onOpen({ type: item.type, id: item.id, project: item.project })}
              >
                <span className="flex min-w-0 flex-1 items-center gap-4">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border text-muted-foreground">
                    {item.type === 'task' ? (
                      <ListTodo className="size-4" />
                    ) : (
                      <ScrollText className="size-4" />
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="flex min-w-0 items-start gap-2">
                      <span className="line-clamp-2 break-words font-medium [overflow-wrap:anywhere]">
                        {item.title}
                      </span>
                      <Badge variant="outline" className="mt-0.5 shrink-0 text-xs font-normal">
                        {item.type === 'task' ? '任务' : '需求'}
                      </Badge>
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {item.code} · {item.project.name}
                    </span>
                  </span>
                  <time
                    dateTime={item.updatedAt}
                    className="shrink-0 text-xs tabular-nums text-muted-foreground"
                  >
                    {updateLabel(item.updatedAt, data.timezone)}
                  </time>
                  <ArrowUpRight className="hidden size-4 shrink-0 text-muted-foreground md:block" />
                </span>
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <WorkbenchEmpty title="还没有最近动态" description="可访问项目的更新会显示在这里。" />
      )}
    </section>
  );
}

const defectStatusLabels: Record<
  WorkbenchDefectsData['assigned']['items'][number]['status'],
  string
> = {
  reported: '待处理',
  in_progress: '处理中',
  waiting_design: '待需求设计',
  ready_for_retest: '已修复',
  closed: '已关闭',
  reopened: '已重开',
};

export function WorkbenchDefects({
  data,
  tenantId,
}: {
  data: WorkbenchDefectsData;
  tenantId: string;
}) {
  const groups = [
    ['assigned', '我负责的'] as const,
    ['reported', '我提交的'] as const,
    ['readyForRetest', '待我回归'] as const,
    ['reopened', '已重开'] as const,
  ];
  const total = groups.reduce((sum, [key]) => sum + data[key].count, 0);
  const projectId = groups.flatMap(([key]) => data[key].items).at(0)?.project.id;
  return (
    <section aria-label="我的缺陷" className="min-w-0 space-y-4 border-t pt-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-2">
            <h2 className="text-base font-semibold">我的缺陷</h2>
            <span className="text-xs text-muted-foreground">{total} 项</span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">需要处理、关注或回归的缺陷</p>
        </div>
        {projectId && (
          <Link
            to={paths.defects(tenantId, projectId)}
            className="text-sm text-primary hover:underline"
          >
            打开缺陷列表 <ArrowUpRight className="inline size-4" />
          </Link>
        )}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {groups.map(([key, label]) => {
          const group = data[key];
          return (
            <div key={key} className="overflow-hidden rounded-xl border">
              <div className="flex items-center justify-between border-b px-4 py-3">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <Bug className="size-4 text-muted-foreground" />
                  {label}
                </span>
                <Badge variant="secondary">{group.count}</Badge>
              </div>
              {group.items.length ? (
                <ul className="divide-y">
                  {group.items.map((item) => (
                    <li key={item.id}>
                      <Link
                        to={paths.defect(tenantId, item.project.id, item.id)}
                        className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-accent/60"
                      >
                        <span className="flex min-w-0 flex-1 flex-col gap-1">
                          <span className="line-clamp-2 text-sm font-medium">{item.title}</span>
                          <span className="text-xs text-muted-foreground">
                            {item.code} · {item.project.name} · {defectStatusLabels[item.status]}
                          </span>
                        </span>
                        <Badge variant="outline">{item.severity}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 py-5 text-sm text-muted-foreground">暂无</p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
