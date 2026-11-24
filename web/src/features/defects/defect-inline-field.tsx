import { FeedbackDialog } from '@/components/common/error-dialog';
import { useRef, useState } from 'react';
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
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FilterTrigger } from '@/components/common/filter-trigger';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { StatusBadge } from '@/components/business/status-badge';
import { PriorityBadge } from '@/components/business/priority-badge';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { updateDefect, transitionDefect } from './api';
import {
  defectPrioritySchema,
  defectSceneLabels,
  defectSceneSchema,
  defectSeveritySchema,
  defectStatusSchema,
} from './schemas';
import type { DefectDetail, DefectResolution, DefectStatus, DefectSummary } from './schemas';
import {
  statusLabels,
  severityLabels,
  resolutionLabels,
  transitions,
  transitionNeedsResolution,
  transitionNeedsReason,
  resolutionOptionsFor,
} from './defect-definitions';

type Field = 'status' | 'scene' | 'priority' | 'severity';
const fieldLabels: Record<Field, string> = {
  status: '状态',
  scene: '场景',
  priority: '优先级',
  severity: '严重程度',
};
type Transition = { to: DefectStatus; from: DefectStatus; version: number; key: string };

function fieldOptions(defect: DefectSummary, field: Field): readonly string[] {
  switch (field) {
    case 'status':
      return transitions[defect.status];
    case 'priority':
      return defectPrioritySchema.options;
    case 'scene':
      return defectSceneSchema.options;
    case 'severity':
      return defectSeveritySchema.options;
  }
}

function failureMessage(cause: unknown): string {
  if (cause instanceof ApiError && cause.code === serverErrorCodes.VERSION_CONFLICT)
    return '缺陷已被他人更新，当前输入已保留，请刷新列表后重新选择。';
  if (cause instanceof ApiError && cause.status !== null && cause.status < 500)
    return cause.message;
  return '提交结果暂时未知，请先刷新列表核对；不会自动重复提交。';
}
function fieldContent(field: Field, value: string) {
  switch (field) {
    case 'status':
      return <StatusBadge status={value} label={statusLabels[defectStatusSchema.parse(value)]} />;
    case 'priority':
      return <PriorityBadge priority={defectPrioritySchema.parse(value)} />;
    case 'scene':
      return defectSceneLabels[defectSceneSchema.parse(value)];
    case 'severity':
      return severityLabels[defectSeveritySchema.parse(value)];
  }
}

/** Shares transition policy with detail; the API remains the authority for versions and permissions. */
export function DefectInlineField({
  tenantId,
  projectId,
  defect,
  field,
  disabled,
  onRefresh,
  onSaved,
}: {
  tenantId: string;
  projectId: string;
  defect: DefectSummary;
  field: Field;
  disabled: boolean;
  onRefresh: (defectId: string) => Promise<void>;
  onSaved: (detail: DefectDetail) => Promise<void>;
}) {
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorEvent, setErrorEvent] = useState(0);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [uncertainResult, setUncertainResult] = useState(false);
  const [transition, setTransition] = useState<Transition | null>(null);
  const [resolution, setResolution] = useState<DefectResolution | ''>('');
  const [reason, setReason] = useState('');
  async function run(action: () => Promise<DefectDetail>): Promise<void> {
    if (disabled || lock.current) return;
    lock.current = true;
    setPending(true);
    setError(null);
    try {
      const saved = await action();
      try {
        await onSaved(saved);
      } catch {
        setError('已保存，列表同步未完成。');
        setErrorEvent((event) => event + 1);
      }
      setTransition(null);
      setNeedsRefresh(false);
      setUncertainResult(false);
    } catch (cause) {
      const stale = cause instanceof ApiError && cause.code === serverErrorCodes.VERSION_CONFLICT;
      const uncertain =
        !(cause instanceof ApiError) || cause.status === null || cause.status >= 500;
      setNeedsRefresh(stale || uncertain);
      setUncertainResult(uncertain);
      setError(failureMessage(cause));
      setErrorEvent((event) => event + 1);
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  function select(value: string): void {
    if (disabled || pending || needsRefresh || value === defect[field]) return;
    const body = { version: defect.version };
    if (field === 'status') {
      const to = defectStatusSchema.parse(value);
      if (!transitions[defect.status].includes(to)) return;
      const request = {
        to,
        from: defect.status,
        version: defect.version,
        key: crypto.randomUUID(),
      };
      if (transitionNeedsResolution(to) || transitionNeedsReason(to)) {
        const options = resolutionOptionsFor(to, defect.status);
        setTransition(request);
        setResolution(options.length === 1 ? (options[0] ?? '') : '');
        setReason('');
        setError(null);
        setNeedsRefresh(false);
      } else {
        void run(() =>
          transitionDefect(tenantId, projectId, defect.id, { ...body, to }, request.key),
        );
      }
      return;
    }
    switch (field) {
      case 'scene':
        void run(() =>
          updateDefect(tenantId, projectId, defect.id, {
            ...body,
            scene: defectSceneSchema.parse(value),
          }),
        );
        break;
      case 'priority':
        void run(() =>
          updateDefect(tenantId, projectId, defect.id, {
            ...body,
            priority: defectPrioritySchema.parse(value),
          }),
        );
        break;
      case 'severity':
        void run(() =>
          updateDefect(tenantId, projectId, defect.id, {
            ...body,
            severity: defectSeveritySchema.parse(value),
          }),
        );
        break;
    }
  }
  async function refresh(): Promise<void> {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    try {
      await onRefresh(defect.id);
      setTransition(null);
      setError(null);
      setNeedsRefresh(false);
    } catch {
      setError('刷新缺陷未完成，当前输入已保留，请重试。');
      setErrorEvent((event) => event + 1);
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={disabled || pending || needsRefresh}
          aria-label={`修改缺陷 ${defect.code} 的${fieldLabels[field]}`}
          render={<FilterTrigger className="max-w-full" pending={pending} />}
        >
          {fieldContent(field, defect[field])}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-40">
          {fieldOptions(defect, field).map((value) => (
            <DropdownMenuItem
              key={value}
              disabled={disabled || pending || value === defect[field]}
              onClick={() => select(value)}
            >
              {fieldContent(field, value)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <FeedbackDialog
        type={uncertainResult ? 'warning' : 'error'}
        message={error}
        eventKey={errorEvent}
        actions={
          !transition &&
          needsRefresh && (
            <Button
              variant="secondary"
              busy={pending}
              busyLabel="回查中…"
              onClick={() => void refresh()}
            >
              刷新列表
            </Button>
          )
        }
      />
      {!transition && needsRefresh && (
        <Button
          variant="secondary"
          busy={pending}
          busyLabel="回查中…"
          onClick={() => void refresh()}
        >
          刷新列表
        </Button>
      )}
      {transition && (
        <UnsavedNavigation
          dirty={Boolean(reason.trim() || resolution)}
          saving={pending}
          description="缺陷状态流转还有未提交的处理结论或说明，离开会丢失本次输入。"
        />
      )}
      <Dialog
        open={transition !== null}
        onOpenChange={(open) => {
          if (!open && !pending) {
            setTransition(null);
            setError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{transition?.to === 'closed' ? '关闭缺陷' : '状态流转'}</DialogTitle>
            <DialogDescription>
              将 {defect.code} 切换为{transition ? statusLabels[transition.to] : ''}
              {transition?.to === 'reopened' ? '，请填写本次重开原因。' : '，请选择处理结论。'}
            </DialogDescription>
          </DialogHeader>
          {transition && transitionNeedsResolution(transition.to) && (
            <Select
              value={resolution}
              onValueChange={(value) => setResolution(value ?? '')}
              disabled={pending || needsRefresh || disabled}
            >
              <SelectTrigger aria-label="处理结论" className="w-full">
                <SelectValue placeholder="选择处理结论" />
              </SelectTrigger>
              <SelectContent>
                {transition &&
                  resolutionOptionsFor(transition.to, transition.from).map((value) => (
                    <SelectItem key={value} value={value}>
                      {resolutionLabels[value]}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          )}
          <MarkdownEditor
            ariaLabel="处理说明"
            value={reason}
            onChange={setReason}
            height={120}
            disabled={pending || needsRefresh || disabled}
            placeholder={
              transition?.to === 'reopened'
                ? '本次重开原因（必填）'
                : '补充处理原因或回归说明（可留空）'
            }
          />
          <DialogFooter>
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => {
                setTransition(null);
                setError(null);
              }}
            >
              取消
            </Button>
            {needsRefresh ? (
              <Button disabled={pending} onClick={() => void refresh()}>
                刷新列表后重新选择
              </Button>
            ) : (
              <Button
                disabled={
                  pending ||
                  disabled ||
                  !transition ||
                  (transitionNeedsResolution(transition.to) && !resolution) ||
                  (transitionNeedsReason(transition.to) && !reason.trim())
                }
                onClick={() => {
                  if (!transition) return;
                  void run(() =>
                    transitionDefect(
                      tenantId,
                      projectId,
                      defect.id,
                      {
                        version: transition.version,
                        to: transition.to,
                        ...(resolution ? { resolution } : {}),
                        ...(reason.trim() ? { reasonMd: reason.trim() } : {}),
                      },
                      transition.key,
                    ),
                  );
                }}
              >
                {transition?.to === 'closed' ? '确认关闭缺陷' : '确认流转'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
