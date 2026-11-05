import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/lib/auth/session';
import { timePolicyQuery } from './queries';
import { TimeEntriesPanel } from './time-entries-panel';
import { TimeError, TimeLoading } from './time-feedback';
import type { TimePolicy } from './schemas';
function TaskTimeContent({
  tenantId,
  projectId,
  taskId,
  policy,
  userId,
  startDate,
}: {
  tenantId: string;
  projectId: string;
  taskId: string;
  policy: TimePolicy;
  userId: string;
  startDate?: string;
}) {
  return (
    <section aria-label="实际工时">
      <TimeEntriesPanel
        key={`entries:${tenantId}:${projectId}:${taskId}`}
        tenantId={tenantId}
        projectId={projectId}
        taskId={taskId}
        userId={userId}
        policy={policy}
        range={{ startDate: startDate ?? policy.today, endDate: policy.today }}
        mode="all"
      />
    </section>
  );
}
export function TaskTimeCard({
  tenantId,
  projectId,
  taskId,
  startDate,
}: {
  tenantId: string;
  projectId: string;
  taskId: string;
  /** Task creation date; the detail card lists all entries since then. */
  startDate?: string;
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
      startDate={startDate}
    />
  );
}
