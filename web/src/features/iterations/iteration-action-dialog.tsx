import { FeedbackDialog } from '@/components/common/error-dialog';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Textarea } from '@/components/ui/textarea';
import { paths } from '@/lib/paths';
import { createPendingWrite, isPendingWriteExpired } from '@/hooks/use-pending-write';
import type { PendingWrite } from '@/hooks/use-pending-write';
import { ApiError, isWriteOutcomeUnknown } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { taskStatusLabels } from '@/lib/work-item-definitions';
import { statusLabels as defectStatusLabels } from '@/features/defects/defect-definitions';
import { executionStatusLabels } from '@/features/testing/test-case-status';
import { iterationStatusLabels } from './format';
import { transitionIteration, type IterationTransition } from './api';
import { iterationReleasePreviewQuery } from './queries';
import type {
  PendingTransition,
  IterationDetail,
  IterationRisks,
  IterationStatus,
} from './schemas';

const groups: ReadonlyArray<
  readonly [keyof IterationRisks, string, Readonly<Record<string, string>>]
> = [
  ['tasks', '未完成任务', taskStatusLabels],
  ['testCases', '未通过用例', executionStatusLabels],
  ['defects', '未关闭缺陷', defectStatusLabels],
];

function hasRisk(risks: IterationRisks) {
  return groups.some(([field]) => risks[field].length > 0);
}

export function ReleaseRisks({
  risks,
  tenantId,
  projectId,
}: {
  risks: IterationRisks;
  tenantId: string;
  projectId: string;
}) {
  const links = {
    tasks: (id: string) => paths.task(tenantId, projectId, id),
    defects: (id: string) => paths.defect(tenantId, projectId, id),
    testCases: (id: string) =>
      paths.testCases(tenantId, projectId) + '?caseId=' + encodeURIComponent(id),
  };
  if (!hasRisk(risks))
    return (
      <p className="text-sm text-muted-foreground">
        未发现未完成任务、未通过的启用用例或未关闭缺陷。请另行确认用例覆盖范围及结果是否适用于当前版本。
      </p>
    );
  return (
    <div className="flex flex-col gap-3">
      {groups.map(([field, label, statuses]) => (
        <section key={field} className="text-sm">
          <h3 className="font-medium">
            {label}（{risks[field].length}）
          </h3>
          <ul className="mt-1 flex flex-col gap-1 text-muted-foreground">
            {risks[field].map((item) => (
              <li key={item.id}>
                <a
                  href={links[field](item.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2"
                >
                  {item.code} · {item.title}
                </a>
                <span className="ml-2 text-xs">{statuses[item.status] ?? item.status}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function IterationActionDialog({
  tenantId,
  projectId,
  iterationId,
  target,
  version,
  pending,
  onPending,
  onExpired,
  onOpenChange,
  onSaved,
}: {
  tenantId: string;
  projectId: string;
  iterationId: string;
  target: IterationStatus;
  version: number;
  pending: PendingWrite<PendingTransition> | null;
  onPending: (value: PendingWrite<PendingTransition> | null) => void;
  onExpired: () => void;
  onOpenChange: (open: boolean) => void;
  onSaved: (response: IterationDetail) => void;
}) {
  const publishing = target === 'published';
  const preview = useQuery({
    ...iterationReleasePreviewQuery(tenantId, projectId, iterationId),
    enabled: publishing && !pending,
    refetchOnMount: 'always',
  });
  const [reason, setReason] = useState(pending?.request.body.reasonMd ?? '');
  const [saving, setSaving] = useState(false);
  const unknown = Boolean(pending);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);

  const risky = Boolean(preview.data && hasRisk(preview.data.risks));
  const requiresReason = !publishing || risky || Boolean(pending?.request.body.reasonMd);
  const canSubmit =
    !saving &&
    (unknown ||
      ((!requiresReason || Boolean(reason.trim())) &&
        (!publishing || Boolean(preview.data && !preview.isFetching && !preview.isError))));

  async function confirm() {
    if (lock.current || !canSubmit) return;
    if (pending && isPendingWriteExpired(pending)) {
      onExpired();
      return;
    }
    const body: IterationTransition = {
      to: target,
      version: publishing && preview.data ? preview.data.version : version,
      ...(requiresReason && reason.trim() ? { reasonMd: reason.trim() } : {}),
      ...(publishing && preview.data ? { riskHash: preview.data.riskHash } : {}),
      ...(publishing && risky ? { confirmRisk: true } : {}),
    };
    const submission = pending ?? createPendingWrite({ body, key: crypto.randomUUID() });

    lock.current = true;
    setSaving(true);
    setError(null);
    if (!pending) onPending(submission);
    try {
      const response = await transitionIteration(
        tenantId,
        projectId,
        iterationId,
        submission.request.body,
        submission.request.key,
      );
      onPending(null);
      onSaved(response);
      onOpenChange(false);
    } catch (cause) {
      const rejected = !isWriteOutcomeUnknown(cause);
      if (rejected) onPending(null);
      if (
        publishing &&
        cause instanceof ApiError &&
        (cause.code === serverErrorCodes.CONTEXT_CHANGED ||
          cause.code === serverErrorCodes.VERSION_CONFLICT)
      ) {
        setError('迭代版本或风险清单已变化，请核对最新清单后重新确认。');
        await preview.refetch();
      } else {
        setError(
          rejected
            ? cause instanceof ApiError
              ? cause.message
              : '操作未完成。'
            : '提交结果未知，请重试原提交核对结果。',
        );
      }
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      disablePointerDismissal={requiresReason && !unknown}
      onOpenChange={(open, details) => {
        if (!open && requiresReason && !unknown && details.reason === 'escape-key') return;
        if (!saving) onOpenChange(open);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {publishing ? '标记已发布' : `回退至${iterationStatusLabels[target]}`}
          </DialogTitle>
          <DialogDescription>
            {publishing
              ? '确认实际发布已成功。未完成事项保持原状态和归属。'
              : '填写本次回退原因，操作将保留在阶段记录中。'}
          </DialogDescription>
        </DialogHeader>
        {publishing && !unknown && (
          <ScrollArea className="max-h-60">
            {preview.isFetching ? (
              <p className="text-sm text-muted-foreground">正在核对发布风险…</p>
            ) : preview.isError ? (
              <>
                <FeedbackDialog
                  message="风险读取失败，请重试。"
                  eventKey={preview.errorUpdatedAt}
                />
                <Button size="sm" variant="secondary" onClick={() => void preview.refetch()}>
                  重试
                </Button>
              </>
            ) : (
              preview.data && (
                <ReleaseRisks
                  tenantId={tenantId}
                  projectId={projectId}
                  risks={preview.data.risks}
                />
              )
            )}
          </ScrollArea>
        )}
        {requiresReason && (
          <Field>
            <FieldLabel htmlFor="iteration-action-reason">
              {publishing ? '风险说明（必填）' : '回退原因（必填）'}
            </FieldLabel>
            <Textarea
              id="iteration-action-reason"
              placeholder={publishing ? '说明已知风险及处理安排' : '简要说明回退原因'}
              maxLength={10000}
              value={reason}
              disabled={saving || unknown}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
        )}
        {error && <FeedbackDialog type={unknown ? 'warning' : 'error'} message={error} />}
        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            {unknown ? '返回核对阶段记录' : '取消'}
          </Button>
          <Button
            type="button"
            busy={saving}
            busyLabel={publishing ? '正在标记已发布…' : '回退中…'}
            disabled={!canSubmit}
            onClick={() => void confirm()}
          >
            {unknown ? '重试原提交' : publishing ? '确认已发布' : '确认回退'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
