import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { TimeEntriesTable } from './time-entries-table';
import { TimeEntryDialog } from './time-entry-dialog';
import type { DateRange, TimePolicy } from './schemas';

/** 带卡片外壳与新建入口的工时明细，用于我的工时弹窗和任务详情的工时页签。 */
export function TimeEntriesPanel({
  tenantId,
  projectId,
  policy,
  range,
  taskId,
  userId,
  mode = 'paged',
  showCreate = true,
}: {
  tenantId: string;
  projectId: string;
  policy: TimePolicy;
  range: DateRange;
  taskId?: string | null;
  userId?: string;
  /** `all` loads every page for a fixed scope and hides the pager (task detail). */
  mode?: 'paged' | 'all';
  showCreate?: boolean;
}) {
  return (
    <Card variant="section" className="border-b-0">
      <CardHeader className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle>工时明细</CardTitle>
          {mode === 'paged' && (
            <CardDescription>
              {`${range.startDate} 至 ${range.endDate} · ${userId ? '本人/所选成员明细' : '项目授权明细'}`}
            </CardDescription>
          )}
        </div>
        {showCreate && (
          <TimeEntryDialog
            tenantId={tenantId}
            projectId={projectId}
            policy={policy}
            fixedTask={taskId}
            recordUserId={policy.canManage ? userId : undefined}
            date={range.endDate > policy.today ? policy.today : range.endDate}
          />
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {policy.projectArchived && (
          <Alert>
            <AlertTitle>项目已归档</AlertTitle>
            <AlertDescription>已有记录可查看，恢复项目后才可维护。</AlertDescription>
          </Alert>
        )}
        <TimeEntriesTable
          tenantId={tenantId}
          projectId={projectId}
          policy={policy}
          range={range}
          taskId={taskId}
          userId={userId}
          mode={mode}
        />
      </CardContent>
    </Card>
  );
}
