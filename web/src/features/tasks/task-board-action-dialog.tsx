import { FeedbackDialog, type FeedbackType } from '@/components/common/error-dialog';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { FieldGroup, Field, FieldLabel, FieldError } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import { taskStatusLabels } from '@/features/projects';
import { requirementDetailQuery } from '@/features/requirements';
import type { TaskSummary } from './schemas';
import { canActOnTask } from './board-policy';
import type { BoardAction } from './board-policy';
const reasonSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, '进入阻塞必须填写原因。')
    .max(10000, '阻塞原因最多 10000 字符。'),
});
export type BoardRequest = { task: TaskSummary; action: BoardAction; key: string };
export function TaskBoardActionDialog({
  request,
  tenantId,
  projectId,
  iterationNames,
  iterationStates,
  pending,
  error,
  unknown,
  feedbackType = unknown ? 'warning' : 'error',
  onSubmit,
  onClose,
  onRefresh,
  returnLabel = '返回看板',
  submitDisabled = false,
  allowDeferUnknown = true,
}: {
  request: BoardRequest;
  tenantId: string;
  projectId: string;
  iterationNames: Map<string, string>;
  iterationStates: Map<string, string>;
  pending: boolean;
  error: string | null;
  unknown: boolean;
  feedbackType?: FeedbackType;
  onSubmit: (reason?: string) => void;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  returnLabel?: string;
  submitDisabled?: boolean;
  allowDeferUnknown?: boolean;
}) {
  const [reading, setReading] = useState(false);
  const form = useForm({ resolver: zodResolver(reasonSchema), defaultValues: { reason: '' } });
  const req = useQuery({
    ...requirementDetailQuery(tenantId, projectId, request.task.requirementId ?? ''),
    enabled: request.action === 'reopen' && Boolean(request.task.requirementId),
  });
  const title =
    request.action === 'blocked'
      ? '填写阻塞原因'
      : request.action === 'cancel'
        ? '取消任务'
        : request.action === 'reopen'
          ? '重开任务'
          : '更新任务状态';
  const iid = request.task.requirementId ? req.data?.iterationId : request.task.iterationId;
  const closed = iid ? iterationStates.get(iid) === 'published' : false;
  const target =
    iid && (!closed || request.task.requirementId)
      ? (iterationNames.get(iid) ?? '关联迭代')
      : '未排入迭代';
  const requirementUnavailable =
    request.action === 'reopen' && Boolean(request.task.requirementId) && !req.data;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending && !reading && (allowDeferUnknown || !unknown)) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {request.task.code} · {request.task.title}；当前状态：
            {taskStatusLabels[request.task.status]}
          </DialogDescription>
        </DialogHeader>
        {request.action === 'cancel' && (
          <p className="text-sm text-muted-foreground">
            取消后保留工时和历史，并从看板移除；可在任务列表筛选“已取消”。父子任务状态不会联动。
          </p>
        )}
        {request.action === 'reopen' && (
          <div className="flex flex-col gap-2 text-sm text-muted-foreground">
            <p>明确重开为待办，父子任务和需求状态不会自动改变。旧关闭快照不变。</p>
            <p>
              {req.isError
                ? null
                : requirementUnavailable
                  ? '正在核对关联需求…'
                  : `重开后迭代：${target}；以服务端提交时校验为准。`}
            </p>
            {request.task.requirementId && closed && (
              <p>关联需求仍属已发布迭代，请先重开需求并核对排期。</p>
            )}
          </div>
        )}
        {request.action === 'reopen' && req.isError && (
          <FeedbackDialog
            message="关联需求加载失败，请重新打开或回查任务。"
            eventKey={req.errorUpdatedAt}
          />
        )}
        {error && <FeedbackDialog type={feedbackType} message={error} />}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (request.action === 'blocked')
              void form.handleSubmit(({ reason }) => onSubmit(reason))(event);
            else onSubmit();
          }}
        >
          {request.action === 'blocked' && (
            <FieldGroup>
              <Field data-invalid={Boolean(form.formState.errors.reason)}>
                <FieldLabel htmlFor="board-blocked-reason">阻塞原因</FieldLabel>
                <Textarea
                  id="board-blocked-reason"
                  placeholder="说明阻塞原因和待解决事项"
                  {...form.register('reason')}
                  aria-invalid={Boolean(form.formState.errors.reason)}
                  disabled={pending || unknown}
                />
                <FieldError errors={[form.formState.errors.reason]} />
              </Field>
            </FieldGroup>
          )}
          {error && (!unknown || allowDeferUnknown) && (
            <Button
              type="button"
              variant="secondary"
              className="my-3"
              disabled={pending || reading}
              onClick={() => {
                setReading(true);
                void onRefresh().finally(() => setReading(false));
              }}
            >
              {reading && <Spinner />}
              {unknown ? '回查任务状态' : '加载最新任务'}
            </Button>
          )}
          <DialogFooter className="mt-4">
            <Button
              type="button"
              variant="secondary"
              disabled={pending || reading}
              onClick={() => {
                if (unknown && !allowDeferUnknown) {
                  setReading(true);
                  void onRefresh().finally(() => setReading(false));
                } else onClose();
              }}
            >
              {reading && <Spinner />}
              {unknown ? (allowDeferUnknown ? '稍后回查' : '回查任务状态') : returnLabel}
            </Button>
            <Button
              type="submit"
              variant={request.action === 'cancel' ? 'destructive' : 'default'}
              disabled={
                !canActOnTask(request.task.status, request.action) ||
                submitDisabled ||
                pending ||
                reading ||
                unknown ||
                requirementUnavailable ||
                Boolean(request.action === 'reopen' && request.task.requirementId && closed)
              }
            >
              {pending && <Spinner />}
              {request.action === 'blocked'
                ? '确认阻塞'
                : request.action === 'cancel'
                  ? '确认取消'
                  : request.action === 'reopen'
                    ? '确认重开'
                    : '确认更新'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
