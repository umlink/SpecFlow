import { TimeTaskPicker } from './time-task-picker';
import { ExportExcelButton } from '@/features/exports/export-excel-button';
import { z } from 'zod';
import { useState } from 'react';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useSession } from '@/lib/auth/session';
import { projectCandidatesQuery } from '@/features/projects';
import { displayHours, shiftDate } from './calendar';
import { dateRangeSchema } from './schemas';
import type { TimePolicy, TimeSummary } from './schemas';
import { timePolicyQuery, timeSummaryQuery } from './queries';
import { TimeEntriesPanel } from './time-entries-panel';
import { TimeError, TimeLoading } from './time-feedback';
import { TimeRangeFilter } from './time-range-filter';

function Summary({ data }: { data: TimeSummary }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ['区间实际投入', data.interval.totalHours, '按所选工作日期汇总'],
          ['任务投入', data.interval.taskHours, '包含任务实际记录'],
          ['非任务投入', data.interval.nonTaskHours, '项目级调研、协作等投入'],
          ['已取消任务投入', data.interval.cancelledTaskHours, '已取消任务的实际投入单列'],
        ].map(([title, value = '0', description]) => (
          <Card key={title}>
            <CardHeader>
              <CardDescription>{title}</CardDescription>
              <CardTitle className="text-2xl tabular-nums">
                {displayHours(value)}
                <span className="ml-1 text-sm text-muted-foreground">h</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">{description}</CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>整个任务累计</CardTitle>
          <CardDescription>
            累计实际与任务总估算比较，独立于上方日期区间；取消任务单列，无估算不计算偏差。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>统计分类</TableHead>
                <TableHead>任务数</TableHead>
                <TableHead>总估算</TableHead>
                <TableHead>累计实际</TableHead>
                <TableHead>累计偏差</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(['active', 'cancelled', 'unestimated'] as const).map((key) => {
                const row = data.cumulative[key];
                return (
                  <TableRow key={key}>
                    <TableCell>
                      {
                        { active: '有效任务', cancelled: '已取消任务', unestimated: '无估算任务' }[
                          key
                        ]
                      }
                    </TableCell>
                    <TableCell>{row.taskCount}</TableCell>
                    <TableCell>{displayHours(row.estimateHours)}h</TableCell>
                    <TableCell>{displayHours(row.actualHours)}h</TableCell>
                    <TableCell>
                      {row.deviationApplicable ? `${displayHours(row.deviationHours)}h` : '不适用'}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>投入参考比例</CardTitle>
          <CardDescription>
            统一工作制参考，不含节假日、请假或人员加入退出折算，不用于评价绩效或断言剩余容量。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p>
            {data.reference.ratio === null
              ? '不适用（参考容量为0）'
              : `${(Number(data.reference.ratio) * 100).toFixed(1)}%`}{' '}
            · 参考容量 {data.reference.capacityHours}h
          </p>
          <p className="text-muted-foreground">
            分母：{data.reference.memberCount}人 × {data.reference.workdayCount}工作日 ×{' '}
            {data.reference.standardDailyHours}h/日
          </p>
          <p className="text-xs text-muted-foreground">
            时区 {data.timezone} · 统计截止 {data.statsAsOf}
          </p>
        </CardContent>
      </Card>
    </>
  );
}
function ProjectTimeContent({
  tenantId,
  projectId,
  policy,
}: {
  tenantId: string;
  projectId: string;
  policy: TimePolicy;
}) {
  const [params, setParams] = useSearchParams();
  const session = useSession();
  const parsed = dateRangeSchema.safeParse({
    startDate: params.get('startDate'),
    endDate: params.get('endDate'),
  });
  const range =
    parsed.success &&
    parsed.data.startDate <= parsed.data.endDate &&
    parsed.data.endDate <= policy.today
      ? parsed.data
      : { startDate: shiftDate(policy.today, -6), endDate: policy.today };
  const requested = params.get('user');
  const requestedTask = params.get('task');
  const taskId = z.uuid().safeParse(requestedTask).success
    ? (requestedTask ?? undefined)
    : undefined;
  const selected =
    requested === 'mine'
      ? 'mine'
      : policy.canManage && z.uuid().safeParse(requested).success
        ? (requested ?? 'all')
        : 'all';
  const memberFilter =
    policy.canManage && selected !== 'all' && selected !== 'mine' ? selected : undefined;
  const userId = selected === 'mine' ? session.user?.id : memberFilter;
  const summary = useQuery(
    timeSummaryQuery(tenantId, projectId, {
      ...range,
      userId,
      taskId,
      groupBy: 'none',
      offset: 0,
      limit: 20,
    }),
  );
  const [memberSearch, setMemberSearch] = useState('');
  const members = useQuery(
    projectCandidatesQuery(tenantId, projectId, memberSearch, policy.canManage),
  );
  const change = (values: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(values)) next.set(key, value);
    setParams(next);
  };
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold">项目工时</h1>
          <p className="text-sm text-muted-foreground">
            区间投入与任务累计分开查看，明细按当前权限展示。
          </p>
        </div>
        <ExportExcelButton
          tenantId={tenantId}
          projectId={projectId}
          kind="time-entries"
          label="导出工时 Excel"
          range={range}
        />
      </header>
      <div className="flex flex-wrap items-end gap-4">
        <TimeRangeFilter
          key={JSON.stringify(range)}
          range={range}
          today={policy.today}
          onApply={(value) => change(value)}
        />
        <Select value={selected} onValueChange={(value) => change({ user: value ?? 'all' })}>
          <SelectTrigger aria-label="工时成员筛选" className="w-48">
            <SelectValue>
              {selected === 'all'
                ? '项目整体'
                : selected === 'mine'
                  ? '仅本人'
                  : (members.data?.items.find((item) => item.userId === selected)?.displayName ??
                    '所选成员')}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="all">项目整体</SelectItem>
              <SelectItem value="mine">仅本人</SelectItem>
              {policy.canManage &&
                members.data?.items.map((item) => (
                  <SelectItem key={item.userId} value={item.userId}>
                    {item.displayName}
                  </SelectItem>
                ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      {policy.canManage && (
        <Field className="max-w-md">
          <FieldLabel htmlFor="time-member-search">查找成员</FieldLabel>
          <Input
            id="time-member-search"
            value={memberSearch}
            onChange={(event) => setMemberSearch(event.target.value)}
            placeholder="按姓名或账号查找，再从成员筛选中选择"
          />
        </Field>
      )}
      <div className="max-w-md">
        <TimeTaskPicker
          tenantId={tenantId}
          projectId={projectId}
          value={taskId ?? 'all'}
          emptyValue="all"
          emptyLabel="全部任务及非任务投入"
          onChange={(value) => change({ task: value })}
        />
      </div>
      {summary.isPending ? (
        <TimeLoading />
      ) : summary.isError ? (
        <TimeError error={summary.error} retry={() => void summary.refetch()} />
      ) : (
        <Summary data={summary.data} />
      )}
      <p className="text-sm text-muted-foreground">
        {policy.canManage && selected === 'all'
          ? '以下为项目成员明细。'
          : '以下仅展示本人或所选成员明细；项目整体统计不代表获准查看其他成员备注。'}
      </p>
      {session.user && (
        <TimeEntriesPanel
          key={`${JSON.stringify(range)}:${selected}:${taskId}`}
          tenantId={tenantId}
          projectId={projectId}
          policy={policy}
          range={range}
          taskId={taskId}
          userId={policy.canManage ? userId : session.user.id}
        />
      )}
    </div>
  );
}
export function ProjectTimePage() {
  const { tenantId = '', projectId = '' } = useParams();
  const policy = useQuery(timePolicyQuery(tenantId, projectId));
  if (policy.isPending) return <TimeLoading />;
  if (policy.isError) return <TimeError error={policy.error} retry={() => void policy.refetch()} />;
  return (
    <ProjectTimeContent
      key={`${tenantId}:${projectId}`}
      tenantId={tenantId}
      projectId={projectId}
      policy={policy.data}
    />
  );
}
