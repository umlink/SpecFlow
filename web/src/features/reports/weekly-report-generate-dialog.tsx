import { useSession } from '@/lib/auth/session';
import { readPendingReport, writePendingReport } from './pending-report';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { AlertCircle, Sparkles } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { paths } from '@/lib/paths';
import { weekStart } from '@/features/timesheets/calendar';
import {
  generateWeeklyReport,
  getWeeklyReportRequest,
  getWeeklyReportRequestByKey,
  cancelWeeklyReportRequest,
} from './api';
import { ApiError, isAbortError } from '@/lib/api/client';
import { generationErrorMessage } from './format';
import { invalidateReports } from './queries';
import { reportRangeSchema } from './schemas';
import type { ReportRequest, ReportRange, ReportProgress } from './schemas';

const pollIntervalMs = 3000;
const pollAttempts = 10;
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
export function WeeklyReportGenerateDialog({
  tenantId,
  projectId,
  today,
  disabledReason,
  open,
  onOpenChange,
}: {
  tenantId: string;
  projectId: string;
  today: string;
  disabledReason: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useSession();
  const storageKey = session.user
    ? `aiflow.pending-report:${session.user.id}:${tenantId}:${projectId}`
    : null;
  const [restored] = useState(() => readPendingReport(storageKey));
  const [pendingKey, setPendingKey] = useState<string | null>(restored?.key ?? null);
  const connection = useRef<AbortController | null>(null);
  const lookup = useRef<AbortController | null>(null);
  const liveRequest = useRef<string | null>(null);
  const [progress, setProgress] = useState<ReportProgress | null>(null);
  const [unknown, setUnknown] = useState(Boolean(restored));
  useEffect(
    () => () => {
      connection.current?.abort();
      lookup.current?.abort();
    },
    [],
  );
  function stop() {
    connection.current?.abort();
    setProgress(null);
    if (liveRequest.current)
      void cancelWeeklyReportRequest(tenantId, projectId, liveRequest.current).catch(
        () => undefined,
      );
  }
  const [range, setRange] = useState<ReportRange>(
    restored?.range ?? {
      periodStart: weekStart(today),
      periodEnd: today,
    },
  );
  const [message, setMessage] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [emptyNotice, setEmptyNotice] = useState<string | null>(null);
  /** A repeated submit keeps the key so the server replays instead of generating twice. */
  function requestKey(): string {
    const key = pendingKey ?? crypto.randomUUID();
    setPendingKey(key);
    writePendingReport(storageKey, { key, range });
    return key;
  }
  const generate = useMutation({
    mutationFn: async (values: ReportRange) => {
      const controller = new AbortController();
      connection.current = controller;
      setProgress(null);
      const result = await generateWeeklyReport(tenantId, projectId, values, requestKey(), {
        signal: controller.signal,
        onProgress: (event) => {
          if (controller.signal.aborted) return;
          if (event.type === 'started') liveRequest.current = event.requestId;
          else setProgress(event.type === 'reset' ? null : event.progress);
        },
      });
      controller.signal.throwIfAborted();
      if (result.requestId === null) return { kind: 'empty' as const, message: result.message };
      let request: ReportRequest = result;
      for (
        let attempt = 0;
        attempt < pollAttempts && request.status === 'processing' && !controller.signal.aborted;
        attempt += 1
      ) {
        await sleep(pollIntervalMs);
        request = await getWeeklyReportRequest(
          tenantId,
          projectId,
          request.requestId,
          controller.signal,
        );
      }
      return { kind: 'request' as const, request };
    },
    onSuccess: async (result) => {
      setMessage(null);
      setProgress(null);
      setUnknown(false);
      if (result.kind === 'empty') {
        setPendingKey(null);
        writePendingReport(storageKey, null);
        setEmptyNotice(result.message);
        return;
      }
      const { request } = result;
      if (request.status !== 'processing') {
        setPendingKey(null);
        writePendingReport(storageKey, null);
      }
      if (request.status === 'success' && request.reportId) {
        setPendingKey(null);
        await invalidateReports(queryClient, tenantId, projectId);
        onOpenChange(false);
        void navigate(paths.report(tenantId, projectId, request.reportId));
        return;
      }
      if (request.status === 'processing') {
        setUnknown(true);
        setMessage('生成仍在进行，稍后刷新历史即可看到结果；同一请求不会重复保存。');
        return;
      }
      if (request.status === 'invalid')
        setMessage('生成结果已失效（权限、能力或配置发生变化），请重新发起。');
      else setMessage(`生成失败：${request.errorCode ?? '未知原因'}。`);
    },
    onError: (error: unknown) => {
      void queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'ai', 'availability'] });
      setProgress(null);
      const unresolved =
        isAbortError(error) ||
        !(error instanceof ApiError) ||
        error.status === null ||
        error.status >= 500;
      setUnknown(unresolved);
      if (!unresolved) {
        setPendingKey(null);
        writePendingReport(storageKey, null);
      }
      setMessage(
        isAbortError(error)
          ? '已停止接收，请回查原请求确认最终状态。'
          : generationErrorMessage(error),
      );
    },
  });
  const check = useMutation({
    mutationFn: async () => {
      if (!pendingKey) throw new Error('没有待回查请求');
      const controller = new AbortController();
      lookup.current = controller;
      const request = await getWeeklyReportRequestByKey(
        tenantId,
        projectId,
        pendingKey,
        controller.signal,
      );
      controller.signal.throwIfAborted();
      return request;
    },
    onSuccess: async (request) => {
      setProgress(null);
      if (request.status === 'processing') {
        setUnknown(true);
        setMessage('原请求仍在处理，请稍后回查。');
        return;
      }
      setUnknown(false);
      setPendingKey(null);
      writePendingReport(storageKey, null);
      if (request.status === 'success' && request.reportId) {
        await invalidateReports(queryClient, tenantId, projectId);
        onOpenChange(false);
        void navigate(paths.report(tenantId, projectId, request.reportId));
      } else setMessage('原请求已结束，可重新发起生成。');
    },
    onError: (error: unknown) => {
      if (isAbortError(error)) return;
      if (error instanceof ApiError && error.status === 404) {
        setUnknown(false);
        setMessage('请求尚未建立，可用原键重试。');
      } else setMessage(generationErrorMessage(error));
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && generate.isPending) stop();
        if (!next) lookup.current?.abort();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>生成项目周报</DialogTitle>
          <DialogDescription>
            统计数字由系统按所选区间与租户时区冻结生成，文字部分由 AI
            组织；生成后需人工核对，不随后续修改重写。
          </DialogDescription>
        </DialogHeader>
        {disabledReason ? (
          <Alert>
            <Sparkles />
            <AlertTitle>暂时无法生成</AlertTitle>
            <AlertDescription>{disabledReason}</AlertDescription>
          </Alert>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              setFieldError(null);
              setEmptyNotice(null);
              const parsed = reportRangeSchema.safeParse(range);
              if (!parsed.success) {
                setFieldError(parsed.error.issues[0]?.message ?? '区间无效');
                return;
              }
              if (parsed.data.periodEnd > today) {
                setFieldError('周报区间不能包含未来日期');
                return;
              }
              generate.mutate(parsed.data);
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="report-start">开始日期</FieldLabel>
                <Input
                  id="report-start"
                  type="date"
                  max={range.periodEnd}
                  value={range.periodStart}
                  disabled={generate.isPending || Boolean(pendingKey)}
                  onChange={(event) => {
                    setPendingKey(null);
                    setEmptyNotice(null);
                    setRange((previous) => ({ ...previous, periodStart: event.target.value }));
                  }}
                />
              </Field>
              <Field data-invalid={Boolean(fieldError)}>
                <FieldLabel htmlFor="report-end">结束日期</FieldLabel>
                <Input
                  id="report-end"
                  type="date"
                  min={range.periodStart}
                  max={today}
                  value={range.periodEnd}
                  disabled={generate.isPending || Boolean(pendingKey)}
                  aria-invalid={Boolean(fieldError)}
                  onChange={(event) => {
                    setPendingKey(null);
                    setEmptyNotice(null);
                    setRange((previous) => ({ ...previous, periodEnd: event.target.value }));
                  }}
                />
                <FieldError>{fieldError}</FieldError>
              </Field>
              <p className="text-xs text-muted-foreground">
                默认本周截至今天；可选历史区间，不能包含未来日期。截止日期按组织时区计算（今天{' '}
                {today}）。
              </p>
            </FieldGroup>
            {emptyNotice && (
              <Alert>
                <AlertCircle />
                <AlertTitle>暂无进展</AlertTitle>
                <AlertDescription>{emptyNotice}</AlertDescription>
              </Alert>
            )}
            {message && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertTitle>生成未完成</AlertTitle>
                <AlertDescription>{message}</AlertDescription>
              </Alert>
            )}
            {generate.isPending && (
              <section
                aria-live="polite"
                className="flex max-h-72 flex-col gap-3 overflow-auto rounded-lg border p-4 text-sm"
              >
                <p className="text-xs text-muted-foreground">临时预览 · 完整校验后才保存正式周报</p>
                {progress ? (
                  <div className="whitespace-pre-wrap">
                    {[progress.summary, progress.progress, progress.risks, progress.nextSteps]
                      .filter(Boolean)
                      .join('\n\n')}
                  </div>
                ) : (
                  <p role="status">正在准备项目事实与模型响应…</p>
                )}
              </section>
            )}
            {unknown && (
              <Button
                type="button"
                variant="secondary"
                disabled={check.isPending}
                onClick={() => check.mutate()}
              >
                回查原请求
              </Button>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  if (generate.isPending) stop();
                  else {
                    lookup.current?.abort();
                    onOpenChange(false);
                  }
                }}
              >
                {generate.isPending ? '停止生成' : '关闭'}
              </Button>
              <Button type="submit" disabled={generate.isPending || unknown}>
                {generate.isPending && <Spinner />}
                {generate.isPending ? '正在生成…' : '生成周报'}
              </Button>
            </DialogFooter>
          </form>
        )}
        {disabledReason && (
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              关闭
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
