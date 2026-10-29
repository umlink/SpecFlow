import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import { z } from 'zod';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { projectsQuery } from '@/features/projects';
import { useSession } from '@/lib/auth/session';
import { displayHours, hourUnits, shiftDate, weekStart } from './calendar';
import { myTimeQuery, timePolicyQuery } from './queries';
import { TimeEntriesPanel } from './time-entries-panel';
import { TimeEntryDialog } from './time-entry-dialog';
import { TimeError, TimeLoading } from './time-feedback';
import type { TimePolicy } from './schemas';

function ProjectRecorder({ tenantId }: { tenantId: string }) {
  const [offset, setOffset] = useState(0),
    [projectId, setProjectId] = useState('');
  const projects = useQuery(projectsQuery(tenantId, 'active', offset, 20));
  const policy = useQuery({ ...timePolicyQuery(tenantId, projectId), enabled: Boolean(projectId) });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={projectId} onValueChange={(value) => setProjectId(value ?? '')}>
        <SelectTrigger aria-label="选择录入项目" className="w-52">
          <SelectValue placeholder="选择项目记录工时">
            {projects.data?.items.find((item) => item.id === projectId)?.name ??
              (projectId ? '所选项目' : '选择项目记录工时')}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {projectId && !projects.data?.items.some((item) => item.id === projectId) && (
              <SelectItem value={projectId}>所选项目</SelectItem>
            )}
            {projects.data?.items.map((project) => (
              <SelectItem key={project.id} value={project.id}>
                {project.name}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <Button
        variant="ghost"
        size="sm"
        aria-label="上一页项目"
        disabled={offset === 0}
        onClick={() => setOffset(Math.max(0, offset - 20))}
      >
        <ChevronLeft />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-label="下一页项目"
        disabled={!projects.data || offset + 20 >= projects.data.total}
        onClick={() => setOffset(offset + 20)}
      >
        <ChevronRight />
      </Button>
      {policy.data && projectId && (
        <TimeEntryDialog
          key={projectId}
          tenantId={tenantId}
          projectId={projectId}
          policy={policy.data}
        />
      )}
      {(projects.isError || policy.isError) && (
        <p role="alert" className="text-sm text-destructive">
          无法加载录入项目或策略，请重新选择。
        </p>
      )}
    </div>
  );
}
function CellDetails({
  tenantId,
  cell,
}: {
  tenantId: string;
  cell: { projectId: string; taskId: string | null; date: string };
}) {
  const policy = useQuery(timePolicyQuery(tenantId, cell.projectId)),
    session = useSession();
  if (policy.isPending || !session.user) return <TimeLoading />;
  if (policy.isError) return <TimeError error={policy.error} retry={() => void policy.refetch()} />;
  return (
    <TimeEntriesPanel
      tenantId={tenantId}
      projectId={cell.projectId}
      policy={policy.data}
      range={{ startDate: cell.date, endDate: cell.date }}
      taskId={cell.taskId}
      userId={session.user.id}
    />
  );
}
function MyWeek({ tenantId, policy }: { tenantId: string; policy: TimePolicy }) {
  const [params, setParams] = useSearchParams();
  const parsed = z.iso.date().safeParse(params.get('week'));
  const start =
    parsed.success && parsed.data <= policy.today
      ? weekStart(parsed.data)
      : weekStart(policy.today);
  const rawOffset = Number(params.get('offset'));
  const offset = Number.isSafeInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
  const range = { startDate: start, endDate: shiftDate(start, 6) };
  const query = useQuery(myTimeQuery(tenantId, range, offset));
  const previous = useQuery(
    myTimeQuery(tenantId, { startDate: shiftDate(start, -7), endDate: shiftDate(start, -1) }, 0),
  );
  const [cell, setCell] = useState<{
    projectId: string;
    taskId: string | null;
    date: string;
  } | null>(null);
  function week(value: string): void {
    setCell(null);
    setParams({ week: value });
  }
  const dates = Array.from({ length: 7 }, (_, index) => shiftDate(start, index));
  const total = query.data?.totalHours;
  const average = total === undefined ? null : Number(hourUnits(total)) / 100 / 7;
  const delta =
    total !== undefined && previous.data
      ? Number(hourUnits(total) - hourUnits(previous.data.totalHours)) / 100
      : null;
  let comparison = '—';
  if (previous.isPending) comparison = '加载中';
  if (previous.isError) comparison = '暂不可用';
  if (delta !== null) comparison = `${delta > 0 ? '+' : ''}${delta.toFixed(2)}h`;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">我的工时</h1>
          <p className="text-sm text-muted-foreground">
            逐条记录真实投入，按租户时区 {policy.timezone} 汇总。
          </p>
        </div>
        <ProjectRecorder tenantId={tenantId} />
      </header>
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          ['本周合计', total === undefined ? '—' : `${displayHours(total)}h`],
          ['日均投入', average === null ? '—' : `${average.toFixed(2)}h`],
          ['较上周', comparison],
        ].map(([title, value]) => (
          <Card key={title}>
            <CardHeader>
              <CardDescription>{title}</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{value}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              {title === '日均投入'
                ? '本周合计 / 7个自然日'
                : title === '较上周'
                  ? '与上一完整周比较，非绩效指标'
                  : '所有分页的当前可访问项目合计'}
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <CardTitle>
              {start} — {range.endDate}
            </CardTitle>
            <CardDescription>点击单元格逐条维护；同任务同日可有多条记录。</CardDescription>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => week(shiftDate(start, -7))}>
              上一周
            </Button>
            <Button variant="outline" size="sm" onClick={() => week(weekStart(policy.today))}>
              本周
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={shiftDate(start, 7) > policy.today}
              onClick={() => week(shiftDate(start, 7))}
            >
              下一周
            </Button>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {query.isPending ? (
            <TimeLoading />
          ) : query.isError ? (
            <TimeError error={query.error} retry={() => void query.refetch()} />
          ) : (
            <>
              {query.data.rows.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>项目 / 任务</TableHead>
                      {dates.map((date, index) => (
                        <TableHead key={date}>
                          {['周一', '周二', '周三', '周四', '周五', '周六', '周日'][index]}
                          <span className="block text-xs text-muted-foreground">
                            {date.slice(5)}
                          </span>
                        </TableHead>
                      ))}
                      <TableHead>合计</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {query.data.rows.map((row) => (
                      <TableRow key={`${row.projectId}:${row.taskId}`}>
                        <TableCell className="max-w-52">
                          <div className="truncate font-medium">{row.projectName}</div>
                          <div className="truncate text-xs text-muted-foreground">
                            {row.taskCode ? `${row.taskCode} · ` : ''}
                            {row.taskTitle ?? '非任务工时'}
                            {row.projectArchived && '（已归档）'}
                          </div>
                        </TableCell>
                        {dates.map((date) => (
                          <TableCell key={date}>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="w-full tabular-nums"
                              disabled={date > policy.today}
                              aria-label={`${row.taskTitle ?? '非任务工时'} ${date} ${row.hoursByDate[date] ?? '0.00'}小时`}
                              onClick={() =>
                                setCell({ projectId: row.projectId, taskId: row.taskId, date })
                              }
                            >
                              {displayHours(row.hoursByDate[date] ?? '0.00')}
                            </Button>
                          </TableCell>
                        ))}
                        <TableCell className="tabular-nums">
                          {displayHours(row.totalHours)}h
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell>全项目日合计</TableCell>
                      {dates.map((date) => (
                        <TableCell key={date}>
                          {displayHours(query.data.dailyTotals[date] ?? '0.00')}
                        </TableCell>
                      ))}
                      <TableCell>{displayHours(query.data.totalHours)}h</TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              ) : (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>本周还没有工时记录</EmptyTitle>
                    <EmptyDescription>选择上方项目，记录任务投入或非任务工作。</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">
                  共 {query.data.totalRows} 个项目/任务分组
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={offset === 0}
                    onClick={() =>
                      setParams({ week: start, offset: String(Math.max(0, offset - 20)) })
                    }
                  >
                    上一页
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={offset + 20 >= query.data.totalRows}
                    onClick={() => setParams({ week: start, offset: String(offset + 20) })}
                  >
                    下一页
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
      <Dialog
        open={cell !== null}
        onOpenChange={(open) => {
          if (!open) setCell(null);
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{cell?.date} 的工时记录</DialogTitle>
            <DialogDescription>逐条新增、编辑或删除，保留真实投入。</DialogDescription>
          </DialogHeader>
          {cell && <CellDetails key={JSON.stringify(cell)} tenantId={tenantId} cell={cell} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
export function MyTimePage() {
  const { tenantId = '' } = useParams();
  const policy = useQuery(timePolicyQuery(tenantId));
  if (policy.isPending) return <TimeLoading />;
  if (policy.isError) return <TimeError error={policy.error} retry={() => void policy.refetch()} />;
  return <MyWeek key={tenantId} tenantId={tenantId} policy={policy.data} />;
}
