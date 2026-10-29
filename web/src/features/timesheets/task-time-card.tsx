import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/lib/auth/session';
import { shiftDate } from './calendar';
import { timePolicyQuery } from './queries';
import { TimeEntriesPanel } from './time-entries-panel';
import { TimeError, TimeLoading } from './time-feedback';
import { TimeRangeFilter } from './time-range-filter';
import type { DateRange, TimePolicy } from './schemas';
function TaskTimeContent({
  tenantId,
  projectId,
  taskId,
  policy,
  userId,
}: {
  tenantId: string;
  projectId: string;
  taskId: string;
  policy: TimePolicy;
  userId: string;
}) {
  const [range, setRange] = useState<DateRange>({
    startDate: shiftDate(policy.today, -6),
    endDate: policy.today,
  });
  return (
    <section aria-label="实际工时" className="flex flex-col gap-4">
      <TimeRangeFilter
        key={`filter:${JSON.stringify(range)}`}
        range={range}
        today={policy.today}
        onApply={setRange}
      />
      <TimeEntriesPanel
        key={`entries:${JSON.stringify(range)}`}
        tenantId={tenantId}
        projectId={projectId}
        taskId={taskId}
        userId={userId}
        policy={policy}
        range={range}
      />
    </section>
  );
}
export function TaskTimeCard({
  tenantId,
  projectId,
  taskId,
}: {
  tenantId: string;
  projectId: string;
  taskId: string;
}) {
  const session = useSession();
  const query = useQuery(timePolicyQuery(tenantId, projectId));
  if (query.isPending || !session.user) return <TimeLoading />;
  if (query.isError) return <TimeError error={query.error} retry={() => void query.refetch()} />;
  return (
    <TaskTimeContent
      key={`${tenantId}:${projectId}:${taskId}`}
      tenantId={tenantId}
      projectId={projectId}
      taskId={taskId}
      policy={query.data}
      userId={session.user.id}
    />
  );
}
