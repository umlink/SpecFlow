import { MarkdownPreview } from '@/components/business/markdown-preview';
import { aiUnavailableMessage, aiFailureMessage } from '@/features/ai/availability-notice';
import { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Sparkles } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, isAbortError } from '@/lib/api/client';
import { aiAvailabilityQuery, featureAvailability } from '@/features/ai/availability';
import {
  requestRiskAdvice,
  getRiskAdviceRequest,
  cancelRiskAdviceRequest,
} from '@/features/ai/api';
import type { RiskAdvice, RiskAdviceProgress } from '@/features/ai/schemas';
import type { RiskType } from './schemas';

export function RiskAdviceButton({
  tenantId,
  projectId,
  riskType,
  subjectId,
  dataAsOf,
}: {
  tenantId: string;
  projectId: string;
  riskType: RiskType;
  subjectId: string;
  dataAsOf: string;
}) {
  const client = useQueryClient();
  const reasonId = useId();
  const [open, setOpen] = useState(false);
  const [advice, setAdvice] = useState<RiskAdvice | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState<RiskAdviceProgress | null>(null);
  const [unknown, setUnknown] = useState(false);
  const connection = useRef<AbortController | null>(null);
  const lookup = useRef<AbortController | null>(null);
  const liveRequest = useRef<string | null>(null);
  const key = useRef<string | null>(null);
  const originalInput = useRef<{ riskType: RiskType; subjectId?: string; dataAsOf: string } | null>(
    null,
  );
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
      void cancelRiskAdviceRequest(tenantId, projectId, liveRequest.current).catch(() => undefined);
  }
  const availability = useQuery(aiAvailabilityQuery(tenantId));
  const feature = featureAvailability(availability.data, 'risk_advice');
  const timeBlocked =
    (riskType === 'overtime' || riskType === 'overload') &&
    availability.data?.features.find((item) => item.feature === 'risk_advice')
      ?.timeBasedAdviceAvailable === false;
  const disabledReason = !feature.available
    ? aiUnavailableMessage(feature.reason)
    : timeBlocked
      ? '组织未允许工时聚合外发，工时类建议不可用；规则风险仍然有效。'
      : null;
  const ask = useMutation({
    mutationFn: async () => {
      const controller = new AbortController();
      connection.current = controller;
      setProgress(null);
      const result = await requestRiskAdvice(
        tenantId,
        projectId,
        (originalInput.current ??= {
          riskType,
          ...(riskType === 'project_due' ? {} : { subjectId }),
          dataAsOf,
        }),
        (key.current ??= crypto.randomUUID()),
        {
          signal: controller.signal,
          onProgress: (event) => {
            if (controller.signal.aborted) return;
            if (event.type === 'started') liveRequest.current = event.requestId;
            else setProgress(event.type === 'reset' ? null : event.progress);
          },
        },
      );
      controller.signal.throwIfAborted();
      return result;
    },
    onSuccess: (result) => {
      setMessage(null);
      setProgress(null);
      if (result.status === 'success') {
        setAdvice(result);
        setUnknown(false);
        key.current = null;
        originalInput.current = null;
      } else {
        setUnknown(true);
        setMessage('模型仍在生成，请回查原请求；建议不会自动修改任务或排期。');
      }
    },
    onError: (error: unknown) => {
      void client.invalidateQueries({ queryKey: ['tenant', tenantId, 'ai', 'availability'] });
      setProgress(null);
      const unresolved =
        isAbortError(error) ||
        !(error instanceof ApiError) ||
        error.status === null ||
        error.status >= 500;
      setUnknown(unresolved);
      if (!unresolved) {
        key.current = null;
        originalInput.current = null;
      }
      if (error instanceof ApiError && typeof error.code === 'number')
        setMessage(aiFailureMessage(error));
      else setMessage('建议请求未完成，请稍后重试。');
    },
  });
  const check = useMutation({
    mutationFn: async () => {
      if (!key.current) throw new Error('没有待回查请求');
      const controller = new AbortController();
      lookup.current = controller;
      const request = await getRiskAdviceRequest(
        tenantId,
        projectId,
        key.current,
        controller.signal,
      );
      controller.signal.throwIfAborted();
      return request;
    },
    onSuccess: (result) => {
      if (result.status === 'processing') {
        setMessage('原建议仍在生成，请稍后回查。');
        return;
      }
      setUnknown(false);
      key.current = null;
      originalInput.current = null;
      setMessage(
        result.status === 'success'
          ? '临时建议已生成但正文不持久保存；请刷新风险后明确重新生成。'
          : '原请求已结束，可重新生成建议。',
      );
    },
    onError: (error: unknown) => {
      if (isAbortError(error)) return;
      if (error instanceof ApiError && error.status === 404) {
        setUnknown(false);
        setMessage('请求尚未建立，可用原键重试。');
      } else setMessage('回查失败，请保留原请求稍后重试。');
    },
  });
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={Boolean(disabledReason)}
        aria-describedby={disabledReason ? reasonId : undefined}
        title={disabledReason ?? '向 AI 请求处置与排期建议'}
        onClick={() => {
          setOpen(true);
          setAdvice(null);
          setMessage(null);
          if (!unknown) ask.mutate();
        }}
      >
        <Sparkles data-icon="inline-start" />
        AI 建议
      </Button>
      {disabledReason && (
        <p id={reasonId} className="max-w-64 text-xs text-muted-foreground">
          {availability.isPending
            ? '正在检查 AI 能力…'
            : availability.isError
              ? 'AI 能力检查失败，请重新检查。'
              : disabledReason}
        </p>
      )}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && ask.isPending) stop();
          if (!next) lookup.current?.abort();
          setOpen(next);
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>AI 处置建议</DialogTitle>
            <DialogDescription>
              建议只作文字参考，需你手工到任务或排期里处理；AI 不会自动采纳或改状态。
            </DialogDescription>
          </DialogHeader>
          {ask.isPending ? (
            <section
              className="flex max-h-[55vh] flex-col gap-3 overflow-auto rounded-lg border p-4 text-sm"
              aria-live="polite"
            >
              <p role="status" className="flex items-center gap-2 text-muted-foreground">
                <Spinner />
                临时预览 · 尚未完成校验
              </p>
              {progress && (
                <p className="whitespace-pre-wrap">
                  {[
                    progress.riskExplanation,
                    ...progress.actions,
                    progress.schedulingBasis,
                    ...progress.questions,
                  ]
                    .filter(Boolean)
                    .join('\n\n')}
                </p>
              )}
              <Button type="button" variant="secondary" onClick={stop}>
                停止生成
              </Button>
            </section>
          ) : message ? (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          ) : advice && advice.status === 'success' ? (
            <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto text-sm">
              <div className="flex items-center gap-2">
                <Badge variant="secondary">建议优先级 {advice.advice.priority}</Badge>
                <span className="text-xs text-muted-foreground">
                  基于{' '}
                  {advice.basedOn.requestedDataAsOf === advice.basedOn.dataAsOf
                    ? '当前数据'
                    : '较早数据'}
                  ；数据变化后建议可能过期，刷新风险后重新请求。
                </span>
              </div>
              <section>
                <h3 className="mb-1 text-xs font-medium text-muted-foreground">风险解释</h3>
                <MarkdownPreview source={advice.advice.riskExplanation} />
              </section>
              <section>
                <h3 className="mb-1 text-xs font-medium text-muted-foreground">建议动作</h3>
                <ul className="list-disc pl-5">
                  {advice.advice.actions.map((action) => (
                    <li key={action}>
                      <MarkdownPreview source={action} />
                    </li>
                  ))}
                </ul>
              </section>
              <section>
                <h3 className="mb-1 text-xs font-medium text-muted-foreground">排期依据</h3>
                <MarkdownPreview source={advice.advice.schedulingBasis} />
              </section>
              {advice.advice.questions.length > 0 && (
                <section>
                  <h3 className="mb-1 text-xs font-medium text-muted-foreground">待确认问题</h3>
                  <ul className="list-disc pl-5">
                    {advice.advice.questions.map((question) => (
                      <li key={question}>
                        <MarkdownPreview source={question} />
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          ) : (
            <Alert>
              <AlertTitle>暂无建议</AlertTitle>
              <AlertDescription>可以重试，或先处理该风险的源数据。</AlertDescription>
            </Alert>
          )}
          {!ask.isPending && unknown && (
            <Button
              type="button"
              variant="secondary"
              disabled={check.isPending}
              onClick={() => check.mutate()}
            >
              回查原请求
            </Button>
          )}
          {!ask.isPending && !unknown && message && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setMessage(null);
                ask.mutate();
              }}
            >
              重新生成建议
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
