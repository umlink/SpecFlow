import { copyText } from '@/lib/copy-text';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Check, Copy, KeyRound } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import { issuePasswordReset } from './api';
import { recoveryRequestSchema } from './schemas';
import type { RecoveryRequestInput, ResetLink } from './schemas';

function expiresLabel(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

export function PlatformRecoveryPanel() {
  const [message, setMessage] = useState<string | null>(null);
  const [issued, setIssued] = useState<ResetLink | null>(null);
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  const form = useForm<RecoveryRequestInput>({
    resolver: zodResolver(recoveryRequestSchema),
    defaultValues: { userIdentifier: '', verifiedReason: '' },
  });
  const issue = useMutation({
    mutationFn: (values: RecoveryRequestInput) => issuePasswordReset(values),
    onSuccess: (link) => setIssued(link),
    onError: (error: unknown) => {
      if (error instanceof ApiError) setMessage(error.message);
      else setMessage('未能签发重置链接，请稍后重试。');
    },
  });
  async function copy(): Promise<void> {
    if (!issued) return;
    try {
      await copyText(issued.resetUrl);
      setCopied('done');
    } catch {
      setCopied('failed');
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <Card variant="section">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="size-4" />
            账号恢复
          </CardTitle>
          <CardDescription>
            仅在核验本人身份后使用。签发的链接一次性有效，完成后会退出该账号在所有设备上的登录；组织管理员无权代为操作。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {issued ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                {expiresLabel(issued.expiresAt)} 前有效，只能使用一次。
              </p>
              <code className="block overflow-x-auto rounded-lg bg-muted px-3 py-2 text-xs break-all">
                {issued.resetUrl}
              </code>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="secondary" onClick={() => void copy()}>
                  {copied === 'done' ? (
                    <Check data-icon="inline-start" />
                  ) : (
                    <Copy data-icon="inline-start" />
                  )}
                  {copied === 'done' ? '已复制' : '复制链接'}
                </Button>
                {copied === 'failed' && (
                  <FeedbackDialog
                    title="复制失败"
                    message="请手动选择上方链接。"
                    onClose={() => setCopied('idle')}
                  />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setIssued(null);
                    setCopied('idle');
                    form.reset();
                  }}
                >
                  再签发一次
                </Button>
              </div>
            </div>
          ) : (
            <form
              noValidate
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                void form.handleSubmit((values) => {
                  setMessage(null);
                  issue.mutate(values);
                })(event);
              }}
            >
              <FieldGroup>
                <Field data-invalid={Boolean(form.formState.errors.userIdentifier)}>
                  <FieldLabel htmlFor="recovery-identifier">用户邮箱或用户名</FieldLabel>
                  <Input
                    id="recovery-identifier"
                    placeholder="输入账号邮箱或用户名"
                    autoComplete="off"
                    aria-invalid={Boolean(form.formState.errors.userIdentifier)}
                    {...form.register('userIdentifier')}
                  />
                  <FieldError>{form.formState.errors.userIdentifier?.message}</FieldError>
                </Field>
                <Field data-invalid={Boolean(form.formState.errors.verifiedReason)}>
                  <FieldLabel htmlFor="recovery-reason">核验说明</FieldLabel>
                  <Textarea
                    id="recovery-reason"
                    rows={3}
                    placeholder="例如：与本人视频核验工牌与身份证，工单 INC-2041"
                    aria-invalid={Boolean(form.formState.errors.verifiedReason)}
                    {...form.register('verifiedReason')}
                  />
                  <p className="text-xs text-muted-foreground">
                    会写入审计日志，请勿填写与身份核验无关的内容。
                  </p>
                  <FieldError>{form.formState.errors.verifiedReason?.message}</FieldError>
                </Field>
              </FieldGroup>
              {message && (
                <FeedbackDialog
                  title="链接未签发"
                  eventKey={message}
                  message={message}
                  onClose={() => setMessage(null)}
                />
              )}
              <Button type="submit" disabled={issue.isPending} className="w-fit">
                {issue.isPending && <Spinner />}
                签发重置链接
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
