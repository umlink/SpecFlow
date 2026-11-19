import { FeedbackDialog } from '@/components/common/error-dialog';
import { DataTable, DataTableValue } from '@/components/common/data-table';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { displayHours, hourUnits } from './calendar';
import type { TimeSummary } from './schemas';

function ratioLabel(value: string | null): string {
  return value === null ? '不适用' : `${(Number(value) * 100).toFixed(1)}%`;
}

type CompositionPart = {
  label: string;
  value: string;
  tone: string;
  note: string;
};

function Composition({ data }: { data: TimeSummary }) {
  const parts: CompositionPart[] = [
    {
      label: '任务投入',
      value: data.interval.taskHours,
      tone: 'bg-primary',
      note: '有效任务与无估算任务',
    },
    {
      label: '非任务投入',
      value: data.interval.nonTaskHours,
      tone: 'bg-chart-4',
      note: '调研、协作等项目投入',
    },
    {
      label: '已取消任务投入',
      value: data.interval.cancelledTaskHours,
      tone: 'bg-muted-foreground/50',
      note: '保留记录，单独统计',
    },
  ];
  const total = parts.reduce((sum, part) => sum + hourUnits(part.value), 0n);
  const widthOf = (value: string) =>
    total === 0n ? 0 : Number((hourUnits(value) * 10000n) / total) / 100;

  return (
    <section aria-labelledby="composition-title" className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="composition-title" className="text-sm font-semibold">
            投入构成
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">当前区间的实际投入如何分布。</p>
        </div>
        <span className="text-sm font-semibold tabular-nums">
          {displayHours(data.interval.totalHours)}h
        </span>
      </div>
      <div
        className="mt-5 flex h-2 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`投入构成：${parts.map((part) => `${part.label}${displayHours(part.value)}小时`).join('，')}`}
      >
        {parts.map((part) => (
          <div
            key={part.label}
            className={part.tone}
            style={{ width: `${widthOf(part.value)}%` }}
            aria-hidden="true"
          />
        ))}
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        {parts.map((part) => (
          <div key={part.label} className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium">
              <span className={`size-2 rounded-full ${part.tone}`} aria-hidden="true" />
              <span>{part.label}</span>
            </div>
            <p className="mt-2 text-xl font-semibold tabular-nums">
              {displayHours(part.value)}
              <span className="ml-1 text-xs font-normal text-muted-foreground">h</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{part.note}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function ReferenceCard({ data }: { data: TimeSummary }) {
  return (
    <section aria-labelledby="reference-title" className="rounded-xl border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="reference-title" className="text-sm font-semibold">
            参考容量
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">统一工作制下的投入比例。</p>
        </div>
        <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
          仅供参考
        </span>
      </div>
      <div className="mt-5 flex items-end justify-between gap-4">
        <div>
          <p className="text-3xl font-semibold tracking-tight tabular-nums">
            {ratioLabel(data.reference.ratio)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            参考容量 {data.reference.capacityHours}h
          </p>
        </div>
        <div className="text-right text-xs leading-5 text-muted-foreground">
          <p>{data.reference.memberCount} 人</p>
          <p>{data.reference.workdayCount} 个工作日</p>
          <p>{data.reference.standardDailyHours}h / 日</p>
        </div>
      </div>
      <p className="mt-5 border-t pt-3 text-xs text-muted-foreground">
        不含节假日、请假或人员加入退出折算，不用于评价绩效或断言剩余容量。
      </p>
    </section>
  );
}

function MemberDistribution({
  members,
  memberCount,
  totalHours,
  names,
  state,
  feedbackKey,
  onRetry,
}: {
  members: { userId: string; hours: string }[];
  memberCount: number;
  totalHours: string;
  names: Map<string, string>;
  state: 'loading' | 'error' | 'ready';
  feedbackKey?: unknown;
  onRetry: () => void;
}) {
  const sorted = [...members].sort((left, right) => Number(right.hours) - Number(left.hours));
  const top = sorted.slice(0, 8);
  const rest = sorted.slice(8);
  const restHours = rest.reduce((sum, row) => sum + Number(row.hours), 0);
  const max = Math.max(Number(top[0]?.hours ?? 0), Number(restHours), 0.01);
  const total = Number(totalHours);
  const percent = (hours: number) => (total > 0 ? Math.round((hours / total) * 1000) / 10 : 0);

  return (
    <section aria-labelledby="members-title" className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 id="members-title" className="text-sm font-semibold">
            成员投入
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            当前区间内各成员的投入排行，按工时从高到低。
          </p>
        </div>
        <span className="text-xs text-muted-foreground">{memberCount} 人参与</span>
      </div>
      {state === 'loading' ? (
        <div className="mt-4 flex flex-col gap-3" role="status" aria-label="正在加载成员投入">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-5 w-full" />
          ))}
        </div>
      ) : state === 'error' ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
          <FeedbackDialog
            title="成员投入加载失败"
            message="已保留其它汇总，请重新加载成员投入。"
            eventKey={feedbackKey}
          />
          <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
            重试
          </Button>
        </div>
      ) : sorted.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">当前区间还没有成员记录。</p>
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          {top.map((row) => (
            <div
              key={row.userId}
              className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_5.5rem] items-center gap-3"
            >
              <span className="truncate text-sm" title={names.get(row.userId)}>
                {names.get(row.userId) ?? `成员 ${row.userId.slice(0, 8)}`}
              </span>
              <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <span
                  className="block h-full rounded-full bg-primary"
                  style={{ width: `${(Number(row.hours) / max) * 100}%` }}
                />
              </span>
              <span className="text-right text-xs tabular-nums">
                {displayHours(row.hours)}h · {percent(Number(row.hours))}%
              </span>
            </div>
          ))}
          {rest.length > 0 && (
            <div className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_5.5rem] items-center gap-3 text-muted-foreground">
              <span className="truncate text-sm">其他 {rest.length} 位</span>
              <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <span
                  className="block h-full rounded-full bg-muted-foreground/50"
                  style={{ width: `${(restHours / max) * 100}%` }}
                />
              </span>
              <span className="text-right text-xs tabular-nums">
                {displayHours(String(restHours))}h · {percent(restHours)}%
              </span>
            </div>
          )}
          {memberCount > sorted.length && (
            <p className="text-xs text-muted-foreground">
              另有 {memberCount - sorted.length} 人未在当前汇总中展开。
            </p>
          )}
        </div>
      )}
    </section>
  );
}

const basisLabels = {
  project_tasks: '项目全部任务',
  explicit_task: '指定任务',
  member_historical_entries: '成员历史记录',
} as const;

function CumulativeTable({ data }: { data: TimeSummary }) {
  return (
    <section aria-labelledby="cumulative-time-title" className="flex min-w-0 flex-col gap-3">
      <div>
        <h2 id="cumulative-time-title" className="text-sm font-semibold">
          整个任务累计
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          不受上方日期区间影响，按任务全部历史实际投入计算；统计口径：
          {basisLabels[data.cumulative.selectionBasis]}。
        </p>
      </div>
      <DataTable
        label="累计投入明细"
        showHeading={false}
        showFooter={false}
        columns={[
          {
            id: 'column0',
            enableHiding: false,
            header: '统计分类',
            size: 200,
            accessorFn: (row) => row.cells[0],
            cell: DataTableValue,
          },
          {
            id: 'column1',
            header: '任务数',
            size: 140,
            accessorFn: (row) => row.cells[1],
            cell: DataTableValue,
          },
          {
            id: 'column2',
            header: '总估算',
            size: 150,
            accessorFn: (row) => row.cells[2],
            cell: DataTableValue,
          },
          {
            id: 'column3',
            header: '累计实际',
            size: 150,
            accessorFn: (row) => row.cells[3],
            cell: DataTableValue,
          },
          {
            id: 'column4',
            header: '累计偏差',
            size: 150,
            accessorFn: (row) => row.cells[4],
            cell: DataTableValue,
          },
        ]}
        data={(['active', 'cancelled', 'unestimated'] as const).map((key) => {
          const row = data.cumulative[key];
          return {
            id: String(key),
            cells: [
              <>
                {{ active: '有效任务', cancelled: '已取消任务', unestimated: '无估算任务' }[key]}
              </>,
              <>{row.taskCount}</>,
              <>{displayHours(row.estimateHours)}h</>,
              <>{displayHours(row.actualHours)}h</>,
              <>{row.deviationApplicable ? `${displayHours(row.deviationHours)}h` : '不适用'}</>,
            ],
          };
        })}
        getRowId={(row) => row.id}
        resetKey="累计投入明细"
        storageKey="krflow:table:project-time-page.tsx:0"
        growColumnId="column0"
        bordered
        stickyLastColumn
        rowHeight={44}
        maxVisibleRows={3}
      />
    </section>
  );
}

export function ProjectTimeAnalysis({
  data,
  members,
  memberCount,
  memberNames,
  memberState,
  membersFeedbackKey,
  onRetryMembers,
  canManage,
  showMembers,
}: {
  data: TimeSummary;
  members: { userId: string; hours: string }[];
  memberCount: number;
  memberNames: Map<string, string>;
  memberState: 'loading' | 'error' | 'ready';
  membersFeedbackKey?: unknown;
  onRetryMembers: () => void;
  canManage: boolean;
  showMembers: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]">
        <Composition data={data} />
        <ReferenceCard data={data} />
      </div>
      {showMembers ? (
        <MemberDistribution
          members={members}
          memberCount={memberCount}
          totalHours={data.interval.totalHours}
          names={memberNames}
          state={memberState}
          feedbackKey={membersFeedbackKey}
          onRetry={onRetryMembers}
        />
      ) : (
        <p className="text-xs text-muted-foreground">
          {canManage
            ? '当前筛选为单个成员，成员投入分布已隐藏。'
            : '成员投入分布仅项目管理者可查看。'}
        </p>
      )}
      <CumulativeTable data={data} />
    </div>
  );
}
