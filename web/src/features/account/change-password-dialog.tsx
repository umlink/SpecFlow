import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle } from 'lucide-react';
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
import { ApiError } from '@/lib/api/client';
import { csrfToken } from '@/lib/auth/session';
import { changePassword } from './api';
import { changePasswordSchema } from './schemas';
import type { ChangePasswordInput } from './schemas';

function failureMessage(error: unknown): string {
  if (error instanceof ApiError) {
    // The server answers 401 for a wrong current password; a stale session also
    // lands here, so the wording covers both without claiming a cause.
    if (error.status === 401) return '当前密码不正确，或登录状态已失效，请重新登录后再试。';
    return error.message;
  }
  return '密码未修改，请稍后重试。';
}

export function ChangePasswordDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const form = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });
  const change = useMutation({
    mutationFn: async (values: ChangePasswordInput) => {
      const token = await csrfToken();
      await changePassword(values, token);
    },
    onSuccess: () => {
      // The change bumps the token version, so this tab's access token is stale.
      // The API client already refreshes once on 401, and the server handed this
      // session a fresh refresh cookie, so staying put keeps the operator working
      // while every other device is signed out.
      form.reset();
      setMessage(null);
      setDone(true);
    },
    onError: (error: unknown) => setMessage(failureMessage(error)),
  });
  function close(): void {
    if (change.isPending) return;
    form.reset();
    setMessage(null);
    setDone(false);
    onOpenChange(false);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
        else {
          setMessage(null);
          setDone(false);
          onOpenChange(true);
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>修改密码</DialogTitle>
          <DialogDescription>
            保存后其它设备上的登录会被全部退出，当前窗口继续使用。
          </DialogDescription>
        </DialogHeader>
        {done ? (
          <div className="flex flex-col gap-4">
            <Alert>
              <AlertTitle>密码已更新</AlertTitle>
              <AlertDescription>
                其它设备上的登录已退出。当前窗口会在下一次请求时自动续期，无需重新登录。
              </AlertDescription>
            </Alert>
            <DialogFooter>
              <Button type="button" onClick={close}>
                知道了
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              void form.handleSubmit((values) => {
                setMessage(null);
                change.mutate(values);
              })(event);
            }}
          >
            <FieldGroup>
              <Field data-invalid={Boolean(form.formState.errors.currentPassword)}>
                <FieldLabel htmlFor="current-password">当前密码</FieldLabel>
                <Input
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  aria-invalid={Boolean(form.formState.errors.currentPassword)}
                  {...form.register('currentPassword')}
                />
                <FieldError>{form.formState.errors.currentPassword?.message}</FieldError>
              </Field>
              <Field data-invalid={Boolean(form.formState.errors.newPassword)}>
                <FieldLabel htmlFor="new-password">新密码</FieldLabel>
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  aria-invalid={Boolean(form.formState.errors.newPassword)}
                  aria-describedby="new-password-hint"
                  {...form.register('newPassword')}
                />
                <p id="new-password-hint" className="text-xs text-muted-foreground">
                  8–128 个字符。
                </p>
                <FieldError>{form.formState.errors.newPassword?.message}</FieldError>
              </Field>
              <Field data-invalid={Boolean(form.formState.errors.confirmPassword)}>
                <FieldLabel htmlFor="confirm-password">确认新密码</FieldLabel>
                <Input
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  aria-invalid={Boolean(form.formState.errors.confirmPassword)}
                  {...form.register('confirmPassword')}
                />
                <FieldError>{form.formState.errors.confirmPassword?.message}</FieldError>
              </Field>
            </FieldGroup>
            {message && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertTitle>密码未修改</AlertTitle>
                <AlertDescription>{message}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={change.isPending} onClick={close}>
                取消
              </Button>
              <Button type="submit" disabled={change.isPending}>
                {change.isPending && <Spinner />}
                保存新密码
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
