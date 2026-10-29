import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import {
  ArrowRight,
  CalendarDays,
  CircleAlert,
  ListTodo,
  RefreshCw,
  ScrollText,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { myTasksQuery, workbenchQuery } from './queries';
import type { DetailTarget, Workbench } from './schemas';
import { WorkbenchEmpty, WorkbenchError, WorkbenchLoading } from './workbench-feedback';
import { calendarLabel, TaskItems, updateLabel } from './workbench-items';
import { StatusBadge } from '@/components/business/status-badge';
import { WorkItemSheet } from './work-item-sheet';

export interface WorkbenchPageProps {
  tenantId: string;
  userName: string;
}
const groups = [
  { key: 'overdue', label: '已逾期' },
  { key: 'today', label: '今天' },
  { key: 'next7Days', label: '未来 7 天' },
  { key: 'noDueDate', label: '无截止' },
] as const;
type GroupKey = (typeof groups)[number]['key'] | 'all';
function selectedGroup(value: string | null): GroupKey {
  return value === 'all' ||
    value === 'overdue' ||
    value === 'today' ||
    value === 'next7Days' ||
    value === 'noDueDate'
    ? value
    : 'today';
}
function MyTasksPage({
  tenantId,
  today,
  onOpen,
}: {
  tenantId: string;
  today: string;
  onOpen: (target: DetailTarget) => void;
}) {
  const [params, setParams] = useSearchParams();
  const parsedLimit = Number(params.get('wbLimit'));
  const limit = [20, 50, 100].includes(parsedLimit) ? parsedLimit : 20;
  const cursor = params.get('wbScope') === tenantId ? params.get('wbCursor') : null;
  const query = useQuery(myTasksQuery(tenantId, cursor, limit));
  function paginate(nextCursor: string | null, nextLimit = limit): void {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set('wbScope', tenantId);
      next.set('wbLimit', String(nextLimit));
      if (nextCursor) next.set('wbCursor', nextCursor);
      else next.delete('wbCursor');
      return next;
    });
  }
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-4">
        <p className="text-xs text-muted-foreground">包含更远截止日期的所有本人未完成任务</p>
        <Select
          items={[
            { value: '20', label: '每页 20 项' },
            { value: '50', label: '每页 50 项' },
            { value: '100', label: '每页 100 项' },
          ]}
          value={String(limit)}
          onValueChange={(value) => {
            if (value) paginate(null, Number(value));
          }}
        >
          <SelectTrigger aria-label="每页任务数量" className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {[20, 50, 100].map((size) => (
                <SelectItem value={String(size)} key={size}>
                  每页 {size} 项
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      {query.isPending ? (
        <WorkbenchLoading />
      ) : query.isError ? (
        <div className="px-5">
          <WorkbenchError error={query.error} onRetry={() => void query.refetch()} />
        </div>
      ) : (
        <>
          {query.data.items.length ? (
            <TaskItems items={query.data.items} today={today} onOpen={onOpen} />
          ) : (
            <WorkbenchEmpty
              title="当前没有未完成任务"
              description="仅展示当前组织中你有权访问项目的本人未完成任务。"
            />
          )}
          <Separator />
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <p className="text-xs text-muted-foreground" aria-live="polite">
              本页 {query.data.items.length} 项 · 共 {query.data.total} 项
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!cursor}
                onClick={() => paginate(null)}
              >
                返回首屏
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={
                  !query.data.pageInfo.hasMore ||
                  !query.data.pageInfo.nextCursor ||
                  query.isFetching
                }
                onClick={() => paginate(query.data.pageInfo.nextCursor)}
              >
                下一页
                <ArrowRight data-icon="inline-end" />
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
function WorkbenchSummary({
  data,
  tenantId,
  onOpen,
}: {
  data: Workbench;
  tenantId: string;
  onOpen: (target: DetailTarget) => void;
}) {
  const [params, setParams] = useSearchParams();
  const active = params.get('view') === 'all' ? 'all' : selectedGroup(params.get('wbGroup'));
  function choose(value: unknown): void {
    if (typeof value !== 'string') return;
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value === 'all') next.set('view', 'all');
      else {
        next.delete('view');
        next.set('wbGroup', selectedGroup(value));
      }
      next.delete('wbCursor');
      return next;
    });
  }
  return (
    <Card className="gap-0 overflow-hidden py-0">
      <CardHeader className="px-5 pt-5 pb-4">
        <div className="flex items-center justify-between gap-3">
          <CardTitle>
            我的任务 <Badge variant="secondary">{data.allTasksTotal}</Badge>
          </CardTitle>
          <Button type="button" variant="ghost" size="sm" onClick={() => choose('all')}>
            查看全部
            <ArrowRight data-icon="inline-end" />
          </Button>
        </div>
        <CardDescription>当前组织中，分配给我的未完成任务</CardDescription>
      </CardHeader>
      <Tabs value={active} onValueChange={choose} className="gap-0">
        <div className="overflow-x-auto px-5 pb-[4px]">
          <TabsList variant="line" className="w-max gap-3">
            {groups.map((group) => (
              <TabsTrigger key={group.key} value={group.key}>
                {group.label}
                <Badge variant="secondary">{data.groups[group.key].count}</Badge>
              </TabsTrigger>
            ))}
            <TabsTrigger value="all">
              全部<Badge variant="secondary">{data.allTasksTotal}</Badge>
            </TabsTrigger>
          </TabsList>
        </div>
        <Separator />
        {groups.map((group) => (
          <TabsContent key={group.key} value={group.key} className="mt-0">
            <CardContent className="px-0">
              <TaskGroup
                data={data.groups[group.key]}
                label={group.label}
                today={data.today}
                onOpen={onOpen}
              />
            </CardContent>
            <CardFooter className="justify-between border-t px-5 py-3">
              <span className="text-xs text-muted-foreground">
                显示前 {data.groups[group.key].items.length} 项，共 {data.groups[group.key].count}{' '}
                项
              </span>
              <Button type="button" variant="link" size="sm" onClick={() => choose('all')}>
                全部未完成任务
                <ArrowRight data-icon="inline-end" />
              </Button>
            </CardFooter>
          </TabsContent>
        ))}
        <TabsContent value="all" className="mt-0">
          <MyTasksPage tenantId={tenantId} today={data.today} onOpen={onOpen} />
        </TabsContent>
      </Tabs>
    </Card>
  );
}
function TaskGroup({
  data,
  label,
  today,
  onOpen,
}: {
  data: Workbench['groups']['today'];
  label: string;
  today: string;
  onOpen: (target: DetailTarget) => void;
}) {
  return data.items.length ? (
    <TaskItems items={data.items} today={today} onOpen={onOpen} />
  ) : (
    <WorkbenchEmpty
      title={`${label}暂无任务`}
      description="可以查看其他分组，或打开全部未完成任务。"
    />
  );
}
function WorkbenchScope({ tenantId, userName }: WorkbenchPageProps) {
  const summary = useQuery(workbenchQuery(tenantId));
  const [target, setTarget] = useState<DetailTarget | null>(null);
  const data = summary.isError ? undefined : summary.data;
  const metrics = data
    ? [
        {
          label: '我的未完成',
          value: data.allTasksTotal,
          icon: ListTodo,
          tone: 'todo',
          caption: '覆盖所有截止日期',
        },
        {
          label: '已逾期',
          value: data.groups.overdue.count,
          icon: CircleAlert,
          tone: data.groups.overdue.count > 0 ? 'danger' : 'todo',
          caption: '优先关注交付进度',
        },
        {
          label: '今日到期',
          value: data.groups.today.count,
          icon: CalendarDays,
          tone: data.groups.today.count > 0 ? 'progress' : 'todo',
          caption: '按组织时区计算',
        },
        {
          label: '我的需求',
          value: data.requirements.total,
          icon: ScrollText,
          tone: 'todo',
          caption: '我当前负责的有效需求',
        },
      ]
    : [];
  return (
    <div className="flex min-w-0 w-full flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 max-w-full flex-col gap-2">
          <p className="text-xs font-medium tracking-widest text-muted-foreground">个人工作台</p>
          <h1 className="break-words text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-3xl">
            你好，{userName}
          </h1>
          <p className="text-sm text-muted-foreground">
            {data
              ? `${calendarLabel(data.today)} · ${data.timezone}`
              : '集中查看手头的工作与最近更新'}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={summary.isFetching}
          onClick={() => void summary.refetch()}
        >
          <RefreshCw data-icon="inline-start" />
          刷新工作台
        </Button>
      </header>
      {summary.isPending ? (
        <Card>
          <WorkbenchLoading />
        </Card>
      ) : summary.isError ? (
        <WorkbenchError error={summary.error} onRetry={() => void summary.refetch()} />
      ) : (
        data && (
          <>
            <section aria-label="我的工作概况" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              {metrics.map((metric) => (
                <Card key={metric.label} size="sm">
                  <CardHeader>
                    <div className="flex items-center justify-between gap-2">
                      <CardDescription>{metric.label}</CardDescription>
                      <span
                        className="rounded-md p-1.5"
                        style={{ backgroundColor: `var(--status-${metric.tone}-bg)` }}
                      >
                        <metric.icon
                          className="size-4"
                          aria-hidden="true"
                          style={{ color: `var(--status-${metric.tone})` }}
                        />
                      </span>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <strong
                      className="text-3xl font-semibold tabular-nums"
                      style={
                        metric.tone === 'danger' ? { color: 'var(--status-danger)' } : undefined
                      }
                    >
                      {metric.value}
                    </strong>
                  </CardContent>
                  <CardFooter>
                    <p className="text-xs text-muted-foreground">{metric.caption}</p>
                  </CardFooter>
                </Card>
              ))}
            </section>
            <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
              <div className="flex min-w-0 flex-col gap-6">
                <WorkbenchSummary data={data} tenantId={tenantId} onOpen={setTarget} />
                <Card>
                  <CardHeader>
                    <CardTitle>最近动态</CardTitle>
                    <CardDescription>当前可访问项目的最新更新</CardDescription>
                  </CardHeader>
                  <CardContent className="px-0">
                    {data.recent.length ? (
                      <ul className="divide-y divide-border">
                        {data.recent.map((item) => (
                          <li key={`${item.type}:${item.id}`}>
                            <Button
                              type="button"
                              variant="ghost"
                              className="h-auto w-full justify-start rounded-none px-5 py-3 text-left"
                              onClick={() =>
                                setTarget({ type: item.type, id: item.id, project: item.project })
                              }
                            >
                              <span className="flex min-w-0 flex-1 items-center gap-3">
                                <Badge variant="outline">
                                  {item.type === 'task' ? '任务' : '需求'}
                                </Badge>
                                <span className="flex min-w-0 flex-1 flex-col gap-1">
                                  <span className="truncate">{item.title}</span>
                                  <span className="truncate text-xs text-muted-foreground">
                                    {item.code} · {item.project.name}
                                  </span>
                                </span>
                                <time
                                  dateTime={item.updatedAt}
                                  className="shrink-0 text-xs text-muted-foreground"
                                >
                                  {updateLabel(item.updatedAt, data.timezone)}
                                </time>
                              </span>
                            </Button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <WorkbenchEmpty
                        title="还没有最近动态"
                        description="可访问项目的更新会显示在这里。"
                      />
                    )}
                  </CardContent>
                </Card>
              </div>
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between gap-3">
                    <CardTitle>我的需求</CardTitle>
                    <Badge variant="secondary">{data.requirements.total}</Badge>
                  </div>
                  <CardDescription>当前由我负责的有效需求</CardDescription>
                </CardHeader>
                <CardContent className="px-0">
                  {data.requirements.items.length ? (
                    <ul className="divide-y divide-border">
                      {data.requirements.items.map((item) => (
                        <li key={item.id}>
                          <Button
                            type="button"
                            variant="ghost"
                            className="h-auto w-full justify-start rounded-none px-5 py-4 text-left"
                            onClick={() =>
                              setTarget({ type: 'requirement', id: item.id, project: item.project })
                            }
                          >
                            <span className="flex min-w-0 flex-1 flex-col items-start gap-2">
                              <span className="line-clamp-2">{item.title}</span>
                              <span className="truncate text-xs text-muted-foreground">
                                {item.code} · {item.project.name}
                              </span>
                              <StatusBadge
                                status={item.status}
                                label={item.status === 'in_progress' ? '实现中' : undefined}
                              />
                            </span>
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <WorkbenchEmpty
                      title="暂无负责的需求"
                      description="分配给你的有效需求会显示在这里。"
                    />
                  )}
                </CardContent>
                <CardFooter>
                  <p className="text-xs text-muted-foreground">
                    显示最近更新的前 {data.requirements.items.length} 项
                  </p>
                </CardFooter>
              </Card>
            </div>
            {target && (
              <WorkItemSheet
                tenantId={tenantId}
                target={target}
                timezone={data.timezone}
                onClose={() => setTarget(null)}
              />
            )}
          </>
        )
      )}
    </div>
  );
}
export function WorkbenchPage(props: WorkbenchPageProps) {
  return <WorkbenchScope key={props.tenantId} {...props} />;
}
