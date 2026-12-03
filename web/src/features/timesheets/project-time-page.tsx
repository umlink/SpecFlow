import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import { ChartNoAxesColumn, List, RotateCcw } from 'lucide-react';
import { z } from 'zod';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { QuerySubmitButton } from '@/components/common/query-submit-button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ExportExcelButton } from '@/features/exports/export-excel-button';
import { projectCandidatesQuery } from '@/features/projects';
import { RequirementSearchSelect } from '@/features/requirements';
import { IterationSearchSelect } from '@/features/iterations';
import { useSession } from '@/lib/auth/session';
import { useQuerySubmit, useUrlDraft } from '@/hooks/use-url-draft';
import { shiftDate } from './calendar';
import { ProjectTimeAnalysis, ProjectTimeAnalysisSkeleton } from './project-time-analysis';
import { TimeEntriesTable, TimeEntriesTableSkeleton } from './time-entries-table';
import { TimeEntryDialog } from './time-entry-dialog';
import { TimeError } from './time-feedback';
import { TimeMemberFilter } from './time-member-filter';
import { TimeRangePresets } from './time-range-presets';
import { TimeTaskFilter } from './time-task-filter';
import { dateRangeSchema } from './schemas';
import type { TimePolicy } from './schemas';
import { entriesQuery, timePolicyQuery, timeScope, timeSummaryQuery } from './queries';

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
  const taskId = z.uuid().safeParse(params.get('task')).data;
  const requirementId = z.uuid().safeParse(params.get('requirement')).data;
  const iterationId = z.uuid().safeParse(params.get('iteration')).data;
  const tasks = { taskId, requirementId, iterationId };
  const selected =
    requested === 'mine'
      ? 'mine'
      : policy.canManage && z.uuid().safeParse(requested).success
        ? (requested ?? 'all')
        : 'all';
  const memberFilter =
    policy.canManage && selected !== 'all' && selected !== 'mine' ? selected : undefined;
  const userId = selected === 'mine' ? session.user?.id : memberFilter;
  const detailUserId = policy.canManage ? userId : session.user?.id;
  const tab = params.get('tab') === 'detail' ? 'detail' : 'analysis';
  const showMemberFilter = policy.canManage || tab === 'analysis';
  const showMembers = policy.canManage && selected === 'all';
  const [draftRequirement, setDraftRequirement] = useUrlDraft(requirementId ?? '');
  const [draftIteration, setDraftIteration] = useUrlDraft(iterationId ?? '');
  const [draftTask, setDraftTask] = useUrlDraft(taskId ?? '');
  const [draftMember, setDraftMember] = useUrlDraft(selected);
  const memberSelection = showMemberFilter ? draftMember : selected;
  const draftFilters = {
    requirement: draftRequirement,
    iteration: draftIteration,
    task: draftTask,
    user: memberSelection === 'all' ? '' : memberSelection,
  };
  const searchSubmit = useQuerySubmit();
  const summary = useQuery({
    ...timeSummaryQuery(tenantId, projectId, {
      ...range,
      ...tasks,
      userId,
      groupBy: 'none',
      offset: 0,
      limit: 20,
    }),
    enabled: tab === 'analysis',
  });
  const draftMemberId = policy.canManage ? z.uuid().safeParse(draftMember).data : undefined;
  const members = useQuery(projectCandidatesQuery(tenantId, projectId, '', Boolean(draftMemberId)));
  const selectedMemberName = members.data?.items.find(
    (member) => member.userId === draftMemberId,
  )?.displayName;

  function applyRange(value: { startDate: string; endDate: string }, period: string): void {
    const next = new URLSearchParams(params);
    next.set('startDate', value.startDate);
    next.set('endDate', value.endDate);
    next.set('period', period);
    setParams(next);
  }
  function applyFilters(): void {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(draftFilters)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const unchanged =
      draftFilters.requirement === (requirementId ?? '') &&
      draftFilters.iteration === (iterationId ?? '') &&
      draftFilters.task === (taskId ?? '') &&
      draftFilters.user === (selected === 'all' ? '' : selected);
    if (unchanged) {
      searchSubmit.submit((client) =>
        client.invalidateQueries(
          {
            queryKey: [...timeScope(tenantId), projectId, tab === 'detail' ? 'entries' : 'summary'],
          },
          { cancelRefetch: false },
        ),
      );
      return;
    }

    const scopedUserId =
      draftFilters.user === 'mine' ? session.user?.id : draftFilters.user || undefined;
    const target = {
      ...range,
      requirementId: draftFilters.requirement || undefined,
      iterationId: draftFilters.iteration || undefined,
      taskId: draftFilters.task || undefined,
    };
    if (tab === 'detail') {
      const options = entriesQuery(tenantId, projectId, {
        ...target,
        userId: policy.canManage ? scopedUserId : session.user?.id,
        limit: 20,
      });
      searchSubmit.submit(
        (client) => client.fetchQuery(options),
        () => setParams(next),
      );
      return;
    }
    const options = timeSummaryQuery(tenantId, projectId, {
      ...target,
      userId: scopedUserId,
      groupBy: 'none',
      offset: 0,
      limit: 20,
    });
    searchSubmit.submit(
      (client) => client.fetchQuery(options),
      () => setParams(next),
    );
  }
  function reset(): void {
    setDraftRequirement('');
    setDraftIteration('');
    setDraftTask('');
    setDraftMember('all');
    const next = new URLSearchParams(params);
    for (const key of [
      'startDate',
      'endDate',
      'period',
      'user',
      'task',
      'requirement',
      'iteration',
    ])
      next.delete(key);
    setParams(next);
  }
  function changeTab(value: string): void {
    const next = new URLSearchParams(params);
    if (value === 'analysis') next.delete('tab');
    else next.set('tab', value);
    setParams(next);
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-5">
      <header className="flex min-w-0 shrink-0 flex-wrap items-start gap-2">
        <TimeRangePresets
          range={range}
          today={policy.today}
          period={params.get('period')}
          onApply={applyRange}
        />
        <form
          aria-label="工时筛选"
          className="flex min-w-[min(34rem,100%)] flex-1 flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            applyFilters();
          }}
        >
          <RequirementSearchSelect
            tenantId={tenantId}
            projectId={projectId}
            mode="filter"
            includeUnlinked={false}
            className="max-w-[min(13rem,100%)]"
            value={draftRequirement}
            onChange={(value) => setDraftRequirement(value ?? '')}
          />
          <IterationSearchSelect
            tenantId={tenantId}
            projectId={projectId}
            includeUnplanned={false}
            className="max-w-[min(10rem,100%)]"
            value={draftIteration}
            onChange={(value) => setDraftIteration(value ?? '')}
          />
          {showMemberFilter && (
            <TimeMemberFilter
              tenantId={tenantId}
              projectId={projectId}
              canManage={policy.canManage}
              className="max-w-[min(8rem,100%)]"
              value={draftMember}
              selectedLabel={selectedMemberName}
              onChange={setDraftMember}
            />
          )}
          <TimeTaskFilter
            tenantId={tenantId}
            projectId={projectId}
            className="max-w-[min(13rem,100%)]"
            value={draftTask || 'all'}
            onChange={(value) => setDraftTask(value === 'all' ? '' : value)}
          />
          <QuerySubmitButton pending={searchSubmit.pending} />
          <Button type="button" size="sm" variant="ghost" onClick={reset}>
            <RotateCcw data-icon="inline-start" />
            重置
          </Button>
        </form>
      </header>

      <Tabs value={tab} onValueChange={changeTab} className="min-h-52 min-w-0 flex-1 gap-4">
        <div className="flex min-w-0 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border">
          <TabsList
            variant="line"
            aria-label="工时视图"
            className="h-auto! w-fit max-w-full flex-wrap p-0 [&_[data-slot=tabs-trigger]]:h-9 [&_[data-slot=tabs-trigger]]:rounded-none [&_[data-slot=tabs-trigger]]:after:-bottom-px!"
          >
            <TabsTrigger value="analysis">
              <ChartNoAxesColumn aria-hidden="true" />
              投入分析
            </TabsTrigger>
            <TabsTrigger value="detail">
              <List aria-hidden="true" />
              工时明细
            </TabsTrigger>
          </TabsList>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {policy.canManage && (
              <ExportExcelButton
                tenantId={tenantId}
                projectId={projectId}
                kind="time-entries"
                label="Excel"
                tooltip="导出工时"
                filters={{ ...range, ...tasks, userId: detailUserId }}
              />
            )}
            <TimeEntryDialog
              key={JSON.stringify([taskId, userId, range.endDate])}
              initialTaskId={taskId}
              tenantId={tenantId}
              projectId={projectId}
              policy={policy}
              recordUserId={policy.canManage ? (userId ?? undefined) : undefined}
              date={range.endDate > policy.today ? policy.today : range.endDate}
            />
          </div>
        </div>
        <TabsContent value="detail" className="flex min-h-0 flex-1 flex-col gap-3">
          {policy.projectArchived && (
            <Alert>
              <AlertTitle>项目已归档</AlertTitle>
              <AlertDescription>已有记录可查看，恢复项目后才可维护。</AlertDescription>
            </Alert>
          )}
          <TimeEntriesTable
            key={JSON.stringify([range, selected, tasks])}
            tenantId={tenantId}
            projectId={projectId}
            policy={policy}
            range={range}
            {...tasks}
            userId={detailUserId}
            layout="project"
          />
        </TabsContent>
        <TabsContent value="analysis" className="min-h-0 flex-1">
          <ScrollArea className="h-full" contentClassName="flex flex-col gap-4 pr-1">
            {summary.isPending ? (
              <ProjectTimeAnalysisSkeleton showMembers={showMembers} />
            ) : summary.isError ? (
              <TimeError error={summary.error} retry={() => void summary.refetch()} />
            ) : (
              <ProjectTimeAnalysis
                data={summary.data}
                tenantId={tenantId}
                projectId={projectId}
                range={range}
                tasks={tasks}
                showMembers={showMembers}
              />
            )}
          </ScrollArea>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ProjectTimeLoading({ analysis }: { analysis: boolean }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-5">
      <div aria-hidden="true" className="flex flex-wrap items-center gap-2">
        {['w-64', 'w-28', 'w-24', 'w-24', 'w-44', 'w-20', 'w-16'].map((width, index) => (
          <Skeleton key={index} className={`h-7 max-w-full rounded-md ${width}`} />
        ))}
      </div>
      <div
        aria-hidden="true"
        className="flex min-h-9 flex-wrap items-center justify-between gap-2 border-b border-border"
      >
        <div className="flex gap-2">
          <Skeleton className="h-5 w-20" />
          <Skeleton className="h-5 w-20" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-7 w-16" />
          <Skeleton className="h-7 w-24" />
        </div>
      </div>
      {analysis ? <ProjectTimeAnalysisSkeleton /> : <TimeEntriesTableSkeleton />}
    </div>
  );
}

export function ProjectTimePage() {
  const { tenantId = '', projectId = '' } = useParams();
  const [params] = useSearchParams();
  const policy = useQuery(timePolicyQuery(tenantId, projectId));
  if (policy.isPending) return <ProjectTimeLoading analysis={params.get('tab') !== 'detail'} />;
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
