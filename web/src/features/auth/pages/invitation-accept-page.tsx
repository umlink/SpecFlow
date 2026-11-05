import { authEntryPath } from '../auth-entry-path';
import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router';
import { AlertCircle, MailCheck } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api/client';
import { recoverSession, useSession } from '@/lib/auth/session';
import { paths } from '@/lib/paths';
import { acceptInvitation, inspectInvitation } from '../invitation-api';

const availabilityMessages: Record<string, string> = {
  used: '该邀请已被使用；如需重新加入，请联系组织管理员重新生成邀请。',
  revoked: '该邀请已被撤销，请联系组织管理员重新生成。',
  expired: '该邀请已过期，请联系组织管理员重新生成。',
  tenant_unavailable: '该组织当前不可用，暂时无法加入。',
};
function expiresLabel(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}
/** The token travels in the hash so it never lands in referrer or server logs. */
function useToken(): string | null {
  const location = useLocation();
  return useMemo(() => {
    const fromHash = location.hash.replace(/^#/, '');
    const hashToken = new URLSearchParams(fromHash).get('token');
    if (hashToken) return hashToken;
    return new URLSearchParams(location.search).get('token');
  }, [location.hash, location.search]);
}
export function InvitationAcceptPage() {
  const token = useToken();
  const session = useSession();
  const navigate = useNavigate();
  const [message, setMessage] = useState<string | null>(null);
  const inspection = useMemo(() => ({ token, key: crypto.randomUUID() }), [token]);
  const query = useQuery({
    queryKey: ['invitation', 'inspect', inspection.key] as const,
    gcTime: 0,
    queryFn: ({ signal }) => inspectInvitation(inspection.token ?? '', signal),
    enabled: Boolean(token),
    retry: false,
  });
  const accept = useMutation({
    mutationFn: async () => {
      await acceptInvitation(token ?? '');
      await recoverSession();
    },
    onSuccess: async () => {
      await navigate(paths.organizations, { replace: true });
    },
    onError: (error: unknown) => {
      if (error instanceof ApiError && error.status === 403)
        setMessage('当前登录账号的邮箱与该邀请绑定的邮箱不一致，请使用被邀请的邮箱登录后再试。');
      else setMessage(error instanceof ApiError ? error.message : '加入未完成，请稍后重试。');
    },
  });
  const next = token
    ? `${paths.invitationAccept}#token=${encodeURIComponent(token)}`
    : paths.invitationAccept;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-6">
      <div className="flex w-full max-w-md flex-col gap-5">
        <header className="flex flex-col gap-2">
          <h1 className="text-[18px] leading-8 font-semibold tracking-tight">加入组织</h1>
          <p className="text-sm text-muted-foreground">
            邀请链接绑定邮箱且只能领取一次；加入后成为普通成员，权限由组织管理员分配。
          </p>
        </header>
        {!token ? (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>邀请链接不完整</AlertTitle>
            <AlertDescription>缺少令牌，请向邀请人索取完整链接后重试。</AlertDescription>
          </Alert>
        ) : query.isPending || session.status === 'initializing' ? (
          <div role="status" aria-label="正在校验邀请" className="flex flex-col gap-2">
            <Skeleton className="h-24 w-full rounded-xl" />
            <span className="sr-only">正在校验邀请</span>
          </div>
        ) : query.isError ? (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertTitle>无法校验邀请</AlertTitle>
            <AlertDescription>
              {query.error instanceof ApiError ? query.error.message : '请检查网络后重试。'}
            </AlertDescription>
          </Alert>
        ) : (
          <div className="flex flex-col gap-4 rounded-xl p-4 ring-1 ring-border">
            <div className="flex items-center gap-2">
              <MailCheck className="size-4 text-[var(--status-progress)]" aria-hidden="true" />
              <span className="text-sm font-medium">{query.data.tenantName}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              {query.data.type === 'owner' ? '组织负责人邀请' : '成员邀请'} ·{' '}
              {expiresLabel(query.data.expiresAt)} 到期
            </p>
            {query.data.availability !== 'available' ? (
              <Alert>
                <AlertCircle />
                <AlertTitle>该邀请不可用</AlertTitle>
                <AlertDescription>
                  {availabilityMessages[query.data.availability] ?? '该邀请当前不可用。'}
                </AlertDescription>
              </Alert>
            ) : session.status === 'authenticated' ? (
              <div className="flex flex-col gap-3">
                <p className="text-sm">
                  将以 <span className="font-medium">{session.user?.displayName}</span>（
                  {session.user?.email}）的身份加入。
                </p>
                {message && (
                  <Alert variant="destructive">
                    <AlertDescription>{message}</AlertDescription>
                  </Alert>
                )}
                <Button
                  type="button"
                  onClick={() => {
                    setMessage(null);
                    accept.mutate();
                  }}
                  disabled={accept.isPending}
                >
                  {accept.isPending && <Spinner />}
                  接受邀请并加入
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <p className="text-sm text-muted-foreground">
                  请使用被邀请的邮箱登录或注册后回来领取；已登录其他账号会因邮箱不一致被拒绝。
                </p>
                <div className="flex gap-2">
                  <Link to={authEntryPath('login', next)} className={buttonVariants()}>
                    登录后加入
                  </Link>
                  <Link
                    to={authEntryPath('register', next)}
                    className={buttonVariants({ variant: 'secondary' })}
                  >
                    注册新账号
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
