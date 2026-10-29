import { useRef, useState } from 'react';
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
import { generateWeeklyReport, getWeeklyReportRequest } from './api';
import { generationErrorMessage } from './format';
import { invalidateReports } from './queries';
import { reportRangeSchema } from './schemas';
import type { ReportRequest, ReportRange } from './schemas';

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
  const keyRef = useRef<string | null>(null);
  const [range, setRange] = useState<ReportRange>({
    periodStart: weekStart(today),
    periodEnd: today,
  });
  const [message, setMessage] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [emptyNotice, setEmptyNotice] = useState<string | null>(null);
  /** A repeated submit keeps the key so the server replays instead of generating twice. */
  function requestKey(): string {
    return (keyRef.current ??= crypto.randomUUID());
  }
  const generate = useMutation({
    mutationFn: async (values: ReportRange) => {
      const result = await generateWeeklyReport(tenantId, projectId, values, requestKey());
      if (result.requestId === null) return { kind: 'empty' as const, message: result.message };
      let request: ReportRequest = result;
      for (
        let attempt = 0;
        attempt < pollAttempts && request.status === 'processing';
        attempt += 1
      ) {
        await sleep(pollIntervalMs);
        request = await getWeeklyReportRequest(
          tenantId,
          projectId,
          request.requestId,
          new AbortController().signal,
        );
      }
      return { kind: 'request' as const, request };
    },
    onSuccess: async (result) => {
      setMessage(null);
      if (result.kind === 'empty') {
        setEmptyNotice(result.message);
        return;
      }
      const { request } = result;
      if (request.status === 'success' && request.reportId) {
        keyRef.current = null;
        await invalidateReports(queryClient, tenantId, projectId);
        onOpenChange(false);
        void navigate(paths.report(tenantId, projectId, request.reportId));
        return;
      }
      if (request.status === 'processing') {
        setMessage('生成仍在进行，稍后刷新历史即可看到结果；同一请求不会重复保存。');
        return;
      }
      if (request.status === 'invalid')
        setMessage('生成结果已失效（权限、能力或配置发生变化），请重新发起。');
      else setMessage(`生成失败：${request.errorCode ?? '未知原因'}。`);
    },
    onError: (error: unknown) => {
      setMessage(generationErrorMessage(error));
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!generate.isPending) onOpenChange(next);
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
                  onChange={(event) => {
                    keyRef.current = null;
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
                  aria-invalid={Boolean(fieldError)}
                  onChange={(event) => {
                    keyRef.current = null;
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
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={generate.isPending}
              >
                取消
              </Button>
              <Button type="submit" disabled={generate.isPending}>
                {generate.isPending && <Spinner />}
                {generate.isPending ? '正在生成…' : '生成周报'}
              </Button>
            </DialogFooter>
          </form>
        )}
        {disabledReason && (
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              关闭
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
