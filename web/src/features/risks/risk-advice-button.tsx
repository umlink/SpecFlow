import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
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
import { ApiError } from '@/lib/api/client';
import { aiAvailabilityQuery, featureAvailability } from '@/features/ai/availability';
import { requestRiskAdvice } from '@/features/ai/api';
import type { RiskAdvice } from '@/features/ai/schemas';
import type { RiskType } from './schemas';

const reasonText: Record<string, string> = {
  AI_DISABLED: '组织尚未启用 AI 能力，请联系管理员在设置中开启。',
  AI_FEATURE_DISABLED: '「风险建议」能力已关闭，请联系管理员开启。',
  AI_NOT_CONFIGURED: '尚未配置 AI 提供商或模型，请联系管理员完成配置。',
  AI_QUOTA_EXCEEDED: '本月 AI 用量已达上限，请联系管理员调整配额。',
};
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
  const [open, setOpen] = useState(false);
  const [advice, setAdvice] = useState<RiskAdvice | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const availability = useQuery(aiAvailabilityQuery(tenantId));
  const feature = featureAvailability(availability.data, 'risk_advice');
  const timeBlocked =
    (riskType === 'overtime' || riskType === 'overload') &&
    availability.data?.features.find((item) => item.feature === 'risk_advice')
      ?.timeBasedAdviceAvailable === false;
  const disabledReason = !feature.available
    ? (reasonText[feature.reason ?? ''] ?? 'AI 风险建议当前不可用')
    : timeBlocked
      ? '组织未允许工时聚合外发，工时类建议不可用；规则风险仍然有效。'
      : null;
  const ask = useMutation({
    mutationFn: () =>
      requestRiskAdvice(
        tenantId,
        projectId,
        {
          riskType,
          ...(riskType === 'project_due' ? {} : { subjectId }),
          dataAsOf,
        },
        crypto.randomUUID(),
      ),
    onSuccess: (result) => {
      setMessage(null);
      if (result.status === 'success') setAdvice(result);
      else setMessage('模型仍在生成，请稍后再试；建议不会自动修改任务或排期。');
    },
    onError: (error: unknown) => {
      if (error instanceof ApiError && typeof error.code === 'number')
        setMessage(reasonText[String(error.code)] ?? error.message);
      else setMessage('建议请求未完成，请稍后重试。');
    },
  });
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={Boolean(disabledReason)}
        title={disabledReason ?? '向 AI 请求处置与排期建议'}
        onClick={() => {
          setOpen(true);
          setAdvice(null);
          setMessage(null);
          ask.mutate();
        }}
      >
        <Sparkles data-icon="inline-start" />
        AI 建议
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>AI 处置建议</DialogTitle>
            <DialogDescription>
              建议只作文字参考，需你手工到任务或排期里处理；AI 不会自动采纳或改状态。
            </DialogDescription>
          </DialogHeader>
          {ask.isPending ? (
            <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Spinner />
              正在生成建议…
            </p>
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
                <p className="whitespace-pre-wrap">{advice.advice.riskExplanation}</p>
              </section>
              <section>
                <h3 className="mb-1 text-xs font-medium text-muted-foreground">建议动作</h3>
                <ul className="list-disc pl-5">
                  {advice.advice.actions.map((action) => (
                    <li key={action}>{action}</li>
                  ))}
                </ul>
              </section>
              <section>
                <h3 className="mb-1 text-xs font-medium text-muted-foreground">排期依据</h3>
                <p className="whitespace-pre-wrap">{advice.advice.schedulingBasis}</p>
              </section>
              {advice.advice.questions.length > 0 && (
                <section>
                  <h3 className="mb-1 text-xs font-medium text-muted-foreground">待确认问题</h3>
                  <ul className="list-disc pl-5">
                    {advice.advice.questions.map((question) => (
                      <li key={question}>{question}</li>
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
        </DialogContent>
      </Dialog>
    </>
  );
}
