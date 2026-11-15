import { requirementUnfinishedStatusValues as reopenTargets } from '@/lib/work-item-definitions';
import { ChevronDown } from 'lucide-react';
import { StatusBadge } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ProjectMemberSearchSelect, requirementStatusLabels } from '@/features/projects';
import { prioritySchema } from './schemas';
import type {
  RequirementInlineEdit,
  RequirementTransitionTarget,
} from './use-requirement-inline-edit';
import type { RequirementSummary } from './schemas';

const transitionTargets: RequirementTransitionTarget[] = [
  'draft',
  'confirmed',
  'in_progress',
  'done',
];

export function RequirementStatusControl({
  requirement,
  edit,
}: {
  requirement: RequirementSummary;
  edit: RequirementInlineEdit;
}) {
  const status = requirement.status;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={edit.disabled}
        aria-label={`修改需求 ${requirement.code} 的状态`}
        render={<Button type="button" variant="secondary" size="sm" className="min-w-0" />}
      >
        <StatusBadge
          status={status}
          label={requirementStatusLabels[status]}
          className="bg-transparent! px-0"
        />
        <ChevronDown data-icon="inline-end" className="text-muted-foreground" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-40">
        {status === 'cancelled' ? (
          <DropdownMenuItem
            disabled={edit.disabled}
            onClick={() => void edit.startReopen(requirement, 'draft')}
          >
            <StatusBadge status="draft" label="重开为草案" />
          </DropdownMenuItem>
        ) : status === 'done' ? (
          reopenTargets.map((target) => (
            <DropdownMenuItem
              key={target}
              disabled={edit.disabled}
              onClick={() => void edit.startReopen(requirement, target)}
            >
              <StatusBadge status={target} label={`重开为${requirementStatusLabels[target]}`} />
            </DropdownMenuItem>
          ))
        ) : (
          transitionTargets
            .filter((target) => target !== status)
            .map((target) => {
              const needsIteration = target === 'in_progress' && !requirement.iterationId;
              return (
                <DropdownMenuItem
                  key={target}
                  disabled={edit.disabled || needsIteration}
                  title={needsIteration ? '需求尚未排入迭代，请先在详情排入迭代' : undefined}
                  onClick={() => void edit.startStatus(requirement, target)}
                >
                  <StatusBadge status={target} label={requirementStatusLabels[target]} />
                </DropdownMenuItem>
              );
            })
        )}
        {status !== 'cancelled' && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={edit.disabled}
              onClick={() => edit.startCancel(requirement)}
            >
              取消需求
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RequirementPriorityControl({
  requirement,
  edit,
}: {
  requirement: RequirementSummary;
  edit: RequirementInlineEdit;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={edit.disabled}
        aria-label={`修改需求 ${requirement.code} 的优先级`}
        render={<Button type="button" variant="secondary" size="sm" className="min-w-0" />}
      >
        <PriorityBadge priority={requirement.priority} />
        <ChevronDown data-icon="inline-end" className="text-muted-foreground" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-40">
        {prioritySchema.options.map((priority) => (
          <DropdownMenuItem
            key={priority}
            disabled={priority === requirement.priority || edit.disabled}
            onClick={() => void edit.startPriority(requirement, priority)}
          >
            <PriorityBadge priority={priority} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RequirementAssigneeControl({
  tenantId,
  projectId,
  requirement,
  edit,
}: {
  tenantId: string;
  projectId: string;
  requirement: RequirementSummary;
  edit: RequirementInlineEdit;
}) {
  return (
    <ProjectMemberSearchSelect
      tenantId={tenantId}
      projectId={projectId}
      mode="assign"
      ariaLabel={`修改需求 ${requirement.code} 的负责人`}
      value={requirement.assignee?.id ?? ''}
      selectedLabel={requirement.assignee?.displayName}
      disabled={edit.disabled}
      onChange={(value) => void edit.startAssignee(requirement, value)}
    />
  );
}

export function RequirementInlineEditFeedback({ edit }: { edit: RequirementInlineEdit }) {
  const complete = edit.confirm?.kind === 'complete' ? edit.confirm : null;
  const cancel = edit.confirm?.kind === 'cancel' ? edit.confirm : null;
  const summary = complete?.summary;
  const unfinished = summary
    ? summary.counts.todo + summary.counts.in_progress + summary.counts.blocked
    : null;
  return (
    <>
      <Dialog
        open={Boolean(edit.error)}
        onOpenChange={(open) => {
          if (!open) edit.dismissError();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>操作未完成</DialogTitle>
            <DialogDescription>{edit.error}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            {edit.needsRefresh ? (
              <Button type="button" disabled={edit.pending} onClick={() => void edit.refresh()}>
                刷新列表
              </Button>
            ) : (
              <Button type="button" variant="secondary" onClick={edit.dismissError}>
                知道了
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(complete)}
        onOpenChange={(open) => {
          if (!open) edit.closeConfirm();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {summary &&
              summary.counts.todo +
                summary.counts.in_progress +
                summary.counts.blocked +
                summary.counts.done ===
                0
                ? '暂无有效关联任务'
                : '请核对关联任务与验收标准'}
            </DialogTitle>
            <DialogDescription>
              {summary
                ? `当前未完成 ${unfinished} 项、已完成 ${summary.counts.done} 项、已取消 ${summary.counts.cancelled} 项。`
                : '任务统计暂不可用，请先查看关联任务核对。'}
              确认完成只改变需求状态，任务不会被自动完成或取消。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={edit.closeConfirm}>
              返回处理任务
            </Button>
            <Button
              type="button"
              disabled={edit.pending}
              onClick={() => void edit.confirmComplete()}
            >
              确认完成需求
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(cancel)}
        onOpenChange={(open) => {
          if (!open) edit.closeConfirm();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>取消需求</DialogTitle>
            <DialogDescription>
              取消后需求进入已取消状态，可重开为草案；关联任务不会被自动取消，仍可继续执行。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={edit.closeConfirm}>
              返回
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={edit.pending}
              onClick={() => void edit.confirmCancel()}
            >
              确认取消需求
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
