import { FeedbackDialog } from '@/components/common/error-dialog';
import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useNavigate } from 'react-router';
import { AlertCircle, KeyRound } from 'lucide-react';

import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { csrfToken, recoverSession } from '@/lib/auth/session';
import { paths } from '@/lib/paths';
import { completePasswordReset } from './api';
import { resetCompleteSchema } from './schemas';
import type { ResetCompleteInput } from './schemas';

/** The token travels in the hash so it never lands in referrer or server logs. */
function useResetToken(): string | null {
  const location = useLocation();
  return useMemo(() => {
    const fromHash = new URLSearchParams(location.hash.replace(/^#/, '')).get('token');
    return fromHash ?? new URLSearchParams(location.search).get('token');
  }, [location.hash, location.search]);
}

function failureMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === serverErrorCodes.INVALID_RESET_TOKEN)
      return '重置链接无效、已过期或已被使用，请联系平台管理员重新签发。';
    if (error.status === 429) return '操作过于频繁，请稍后再试。';
    return error.message;
  }
  return '密码未重置，请稍后重试。';
}

export function PasswordResetPage() {
  const token = useResetToken();
  const navigate = useNavigate();
  const [message, setMessage] = useState<string | null>(null);
  const tokenValid = token ? /^[A-Za-z0-9_-]{43}$/.test(token) : false;
  const form = useForm<ResetCompleteInput>({
    resolver: zodResolver(resetCompleteSchema),
    defaultValues: { token: token ?? '', newPassword: '', confirmPassword: '' },
  });
  const submit = useMutation({
    mutationFn: async (values: ResetCompleteInput) => {
      const csrf = await csrfToken();
      await completePasswordReset({ ...values, token: token ?? '' }, csrf);
      // Every session was revoked server-side; drop the local one before asking
      // for a fresh login.
      await recoverSession();
    },
    onSuccess: async () => {
      await navigate(`${paths.login}?reset=done`, { replace: true });
    },
    onError: (error: unknown) => setMessage(failureMessage(error)),
  });
  if (!tokenValid) {
    return (
      <main className="grid min-h-dvh place-items-center bg-muted/30 px-4 py-10">
        <Card variant="section" className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertCircle className="size-5" />
              重置链接不可用
            </CardTitle>
            <CardDescription>
              {token
                ? '该链接格式不正确，可能复制时被截断。请向平台管理员重新申请。'
                : '链接里缺少重置凭证，可能未完整复制。请向平台管理员重新申请。'}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-xs text-muted-foreground">
              账号恢复只能由平台管理员核验身份后发起，组织管理员无法代为重置。
            </p>
            <Link to={paths.login} className={buttonVariants({ variant: 'secondary' })}>
              返回登录
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }
  return (
    <main className="grid min-h-dvh place-items-center bg-muted/30 px-4 py-10">
      <Card variant="section" className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="size-5" />
            设置新密码
          </CardTitle>
          <CardDescription>重置成功后所有设备都需要用新密码重新登录。</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              void form.handleSubmit((values) => {
                setMessage(null);
                submit.mutate(values);
              })(event);
            }}
          >
            <FieldGroup>
              <Field data-invalid={Boolean(form.formState.errors.newPassword)}>
                <FieldLabel htmlFor="reset-password">新密码</FieldLabel>
                <Input
                  id="reset-password"
                  placeholder="至少 8 个字符"
                  type="password"
                  autoComplete="new-password"
                  aria-invalid={Boolean(form.formState.errors.newPassword)}
                  aria-describedby="reset-password-hint"
                  {...form.register('newPassword')}
                />
                <p id="reset-password-hint" className="text-xs text-muted-foreground">
                  8–128 个字符。
                </p>
                <FieldError>{form.formState.errors.newPassword?.message}</FieldError>
              </Field>
              <Field data-invalid={Boolean(form.formState.errors.confirmPassword)}>
                <FieldLabel htmlFor="reset-confirm">确认新密码</FieldLabel>
                <Input
                  id="reset-confirm"
                  placeholder="再次输入新密码"
                  type="password"
                  autoComplete="new-password"
                  aria-invalid={Boolean(form.formState.errors.confirmPassword)}
                  {...form.register('confirmPassword')}
                />
                <FieldError>{form.formState.errors.confirmPassword?.message}</FieldError>
              </Field>
            </FieldGroup>
            {message && (
              <FeedbackDialog
                title="密码未重置"
                eventKey={message}
                message={message}
                onClose={() => setMessage(null)}
              />
            )}
            <Button type="submit" disabled={submit.isPending}>
              {submit.isPending && <Spinner />}
              重置密码
            </Button>
            <Link
              to={paths.login}
              className="text-center text-xs text-muted-foreground underline underline-offset-4"
            >
              返回登录
            </Link>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
