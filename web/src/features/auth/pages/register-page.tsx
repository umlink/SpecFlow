import { FeedbackDialog } from '@/components/common/error-dialog';
import { authEntryPath, authNext } from '../auth-entry-path';
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, Navigate, useNavigate, useLocation } from 'react-router';

import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { csrfToken, loginSession, useSession } from '@/lib/auth/session';
import { paths } from '@/lib/paths';
import { registerAccount, registerInputSchema } from '../invitation-api';
import type { RegisterInput } from '../invitation-api';

export function RegisterPage() {
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const next = authNext(location.search, location.hash);
  const [message, setMessage] = useState<string | null>(null);
  const form = useForm<RegisterInput>({
    resolver: zodResolver(registerInputSchema),
    defaultValues: { email: '', username: '', displayName: '', password: '' },
  });
  const register = useMutation({
    mutationFn: async (values: RegisterInput) => {
      const token = await csrfToken();
      await registerAccount(values, token);
      await loginSession({ identifier: values.email, password: values.password });
      return values.email;
    },
    onSuccess: async () => {
      await navigate(next ?? paths.organizations, { replace: true });
    },
    onError: (error: unknown) => {
      if (error instanceof ApiError && error.code === serverErrorCodes.ACCOUNT_EXISTS)
        setMessage('该邮箱或用户名已被注册，请直接登录。');
      else setMessage(error instanceof ApiError ? error.message : '注册未完成，请稍后重试。');
    },
  });
  if (session.status === 'authenticated' && !register.isPending)
    return <Navigate to={next ?? paths.organizations} replace />;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-6">
      <div className="flex w-full max-w-md flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="text-[18px] leading-8 font-semibold tracking-tight">创建账号</h1>
          <p className="text-sm text-muted-foreground">
            注册后需要接收组织邀请才能加入工作空间；账号本身不属于任何组织。
          </p>
        </header>
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(event) => {
            void form.handleSubmit((values) => {
              setMessage(null);
              register.mutate(values);
            })(event);
          }}
        >
          <FieldGroup>
            <Field data-invalid={Boolean(form.formState.errors.email)}>
              <FieldLabel htmlFor="register-email">邮箱</FieldLabel>
              <Input
                id="register-email"
                placeholder="name@example.com"
                type="email"
                autoComplete="email"
                aria-invalid={Boolean(form.formState.errors.email)}
                {...form.register('email')}
              />
              <FieldError>{form.formState.errors.email?.message}</FieldError>
            </Field>
            <Field data-invalid={Boolean(form.formState.errors.username)}>
              <FieldLabel htmlFor="register-username">用户名</FieldLabel>
              <Input
                id="register-username"
                placeholder="例如 lin.xiao"
                autoComplete="username"
                aria-invalid={Boolean(form.formState.errors.username)}
                {...form.register('username')}
              />
              <FieldError>{form.formState.errors.username?.message}</FieldError>
            </Field>
            <Field data-invalid={Boolean(form.formState.errors.displayName)}>
              <FieldLabel htmlFor="register-display-name">显示名称</FieldLabel>
              <Input
                id="register-display-name"
                placeholder="例如 林晓"
                autoComplete="name"
                aria-invalid={Boolean(form.formState.errors.displayName)}
                {...form.register('displayName')}
              />
              <FieldError>{form.formState.errors.displayName?.message}</FieldError>
            </Field>
            <Field data-invalid={Boolean(form.formState.errors.password)}>
              <FieldLabel htmlFor="register-password">密码</FieldLabel>
              <Input
                id="register-password"
                placeholder="至少 8 个字符"
                type="password"
                autoComplete="new-password"
                aria-invalid={Boolean(form.formState.errors.password)}
                {...form.register('password')}
              />
              <FieldError>{form.formState.errors.password?.message}</FieldError>
              <p className="text-xs text-muted-foreground">至少 8 个字符。</p>
            </Field>
          </FieldGroup>
          {message && (
            <FeedbackDialog
              title="注册未完成"
              eventKey={message}
              message={message}
              onClose={() => setMessage(null)}
            />
          )}
          <Button type="submit" size="lg" disabled={register.isPending}>
            {register.isPending && <Spinner />}
            注册并登录
          </Button>
        </form>
        <p className="text-sm text-muted-foreground">
          已有账号？
          <Link to={authEntryPath('login', next)} className="ml-1 underline underline-offset-4">
            去登录
          </Link>
        </p>
      </div>
    </main>
  );
}
