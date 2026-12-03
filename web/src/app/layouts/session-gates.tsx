import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation, useParams } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Brand } from '@/components/common/brand';
import { Button } from '@/components/ui/button';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
  EmptyMedia,
} from '@/components/ui/empty';
import { Link } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { useSession, recoverSession, switchTenantSession } from '@/lib/auth/session';
import { paths } from '@/lib/paths';

export function SessionLoading({ label = '正在恢复你的工作空间' }: { label?: string }) {
  return (
    <main
      className="mx-auto flex min-h-svh w-full max-w-sm flex-col justify-center gap-8 px-6"
      aria-busy="true"
    >
      <Brand />
      <div role="status">
        <p className="mb-5 text-sm text-muted-foreground">{label}</p>
        <div className="flex flex-col gap-3">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </div>
    </main>
  );
}
export function RecoveryScreen() {
  const session = useSession();
  const [pending, setPending] = useState(false);
  async function retry() {
    setPending(true);
    try {
      await recoverSession();
    } catch {
      /* Session retains the sanitized error and previous identity. */
    } finally {
      setPending(false);
    }
  }
  return (
    <main className="mx-auto flex min-h-svh max-w-lg items-center px-6 py-8">
      <FeedbackDialog
        title="暂时无法恢复会话"
        message={
          session.error?.message ?? '请检查网络连接后重试。上次的登录状态不会因网络故障而被清除。'
        }
        eventKey={session.error}
      />
      <Empty className="gap-6 p-0">
        <EmptyHeader>
          <EmptyMedia>
            <Brand />
          </EmptyMedia>
          <EmptyTitle className="text-lg font-semibold">恢复工作空间</EmptyTitle>
          <EmptyDescription>你可以重试恢复连接，或使用账号登录。</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row flex-wrap justify-center">
          <Button
            busy={pending}
            onClick={() => {
              void retry();
            }}
          >
            {pending ? (
              <Spinner data-icon="inline-start" aria-hidden="true" />
            ) : (
              <RefreshCw data-icon="inline-start" />
            )}
            重试恢复
          </Button>
          <Button variant="link" render={<Link to={paths.login} />} nativeButton={false}>
            使用账号登录
          </Button>
        </EmptyContent>
      </Empty>
    </main>
  );
}
export function AuthGate() {
  const session = useSession();
  const location = useLocation();
  if (session.status === 'initializing') return <SessionLoading />;
  if (session.status === 'unavailable' && !session.user) return <RecoveryScreen />;
  if (session.status === 'anonymous')
    return (
      <Navigate
        to={paths.login}
        replace
        state={{ from: location.pathname + location.search + location.hash }}
      />
    );
  return <Outlet />;
}
export function RootLanding() {
  const session = useSession();
  const active = session.tenants.filter(
    (tenant) => tenant.status === 'active' && tenant.membershipStatus === 'active',
  );
  const current =
    active.find((tenant) => tenant.id === session.tenantId) ??
    (active.length === 1 ? active[0] : undefined);
  return <Navigate replace to={current ? paths.workbench(current.id) : paths.organizations} />;
}
export function TenantScopeGate() {
  const { tenantId = '' } = useParams();
  return <TenantScope key={tenantId} tenantId={tenantId} />;
}
function TenantScope({ tenantId }: { tenantId: string }) {
  const session = useSession();
  const valid = z.uuid().safeParse(tenantId).success;
  const tenant = session.tenants.find((item) => item.id === tenantId);
  const available = valid && tenant?.status === 'active' && tenant.membershipStatus === 'active';
  const mutation = useMutation({ mutationFn: switchTenantSession });
  const { mutate, isIdle } = mutation;
  const needsSwitch =
    available && session.tenantId !== tenantId && session.status === 'authenticated';
  useEffect(() => {
    if (needsSwitch && isIdle) mutate(tenantId);
  }, [needsSwitch, isIdle, mutate, tenantId]);
  if (!available || mutation.isError)
    return (
      <main className="mx-auto flex min-h-svh max-w-lg items-center px-6">
        <FeedbackDialog
          title="暂时无法访问此组织"
          message={
            mutation.isError &&
            (mutation.error instanceof ApiError
              ? mutation.error.message
              : '组织可能已停用，或你的成员资格已发生变化。你的账号仍保持登录。')
          }
          eventKey={mutation.error}
        />
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <AlertCircle />
            </EmptyMedia>
            <EmptyTitle>{mutation.isError ? '组织访问' : '暂时无法访问此组织'}</EmptyTitle>
            <EmptyDescription>
              {mutation.isError
                ? '你可以重试进入，或选择其他组织。'
                : '组织可能已停用，或你的成员资格已发生变化。你的账号仍保持登录。'}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button render={<Link to={paths.organizations} />} nativeButton={false}>
              选择其他组织
            </Button>
            {mutation.isError && (
              <Button variant="outline" onClick={() => mutate(tenantId)}>
                重试进入
              </Button>
            )}
          </EmptyContent>
        </Empty>
      </main>
    );
  if (session.tenantId !== tenantId)
    return session.status === 'unavailable' ? (
      <RecoveryScreen />
    ) : (
      <SessionLoading label="正在切换组织" />
    );
  return <Outlet />;
}
export function ConnectionNotice() {
  const session = useSession();
  if (session.status !== 'unavailable') return null;
  return (
    <>
      <FeedbackDialog
        type="warning"
        title="连接暂时中断，当前页面已保留"
        message={session.error?.message ?? '请检查连接后重试，当前登录状态已保留。'}
        eventKey={session.error}
      />
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          void recoverSession().catch(() => undefined);
        }}
      >
        重新连接
      </Button>
    </>
  );
}
