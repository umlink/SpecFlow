import { FeedbackDialog } from '@/components/common/error-dialog';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ArrowRight, Building2, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import { Brand } from '@/components/common/brand';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';

import { ApiError } from '@/lib/api/client';
import { useSession, switchTenantSession, logoutSession, recoverSession } from '@/lib/auth/session';
import { paths } from '@/lib/paths';

const roleLabel: Record<string, string> = { owner: '所有者', admin: '管理员', member: '成员' };
export function OrganizationsPage() {
  const session = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedbackType, setFeedbackType] = useState<'error' | 'warning'>('error');
  const isPlatformAdmin = session.user?.platformRole === 'platform_admin';
  async function enter(id: string) {
    if (busy) return;
    setBusy(id);
    setError(null);
    setFeedbackType('error');
    try {
      await switchTenantSession(id);
      await navigate(paths.workbench(id));
    } catch (cause: unknown) {
      setError(cause instanceof ApiError ? cause.message : '暂时无法进入组织，请稍后重试。');
    } finally {
      setBusy(null);
    }
  }
  async function refresh() {
    setBusy('refresh');
    setFeedbackType('error');
    try {
      await recoverSession();
    } catch (cause: unknown) {
      setError(cause instanceof ApiError ? cause.message : '无法刷新组织列表。');
    } finally {
      setBusy(null);
    }
  }
  async function exit() {
    setBusy('logout');
    try {
      await logoutSession();
      await navigate(paths.login, { replace: true });
    } catch (cause: unknown) {
      setFeedbackType('warning');
      setError(cause instanceof ApiError ? cause.message : '退出结果尚未确认，请重试。');
    } finally {
      setBusy(null);
    }
  }
  return (
    <main className="min-h-svh bg-muted/30 px-6 py-10">
      <div className="mx-auto flex max-w-3xl flex-col gap-12">
        <header className="flex items-center justify-between gap-6">
          <Brand />
          <div className="flex items-center gap-2">
            {isPlatformAdmin && (
              <Button
                variant="secondary"
                render={<Link to={paths.platform} />}
                nativeButton={false}
              >
                <ShieldCheck data-icon="inline-start" />
                平台管理
              </Button>
            )}
            <Button
              variant="ghost"
              disabled={Boolean(busy)}
              onClick={() => {
                void exit();
              }}
            >
              <LogOut data-icon="inline-start" />
              退出登录
            </Button>
          </div>
        </header>
        <section className="mx-auto flex w-full max-w-xl flex-col gap-6 py-8">
          <div>
            <p className="text-sm text-muted-foreground">你好，{session.user?.displayName}</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight">选择你的工作空间</h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              组织里的需求、任务与协作，从这里继续。
            </p>
          </div>
          {error && (
            <FeedbackDialog
              type={feedbackType}
              title={feedbackType === 'warning' ? '退出结果尚未确认' : '操作未完成'}
              eventKey={error}
              message={error}
              onClose={() => setError(null)}
            />
          )}
          <Card variant="section">
            <CardHeader>
              <CardTitle>我的组织</CardTitle>
              <CardDescription>
                {session.tenants.length
                  ? '只能进入组织与成员资格均有效的工作空间。'
                  : '加入组织后，你的工作空间会显示在这里。'}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {session.tenants.length === 0 ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Building2 />
                    </EmptyMedia>
                    <EmptyTitle>还没有加入组织</EmptyTitle>
                    <EmptyDescription>
                      请联系组织管理员获取邀请链接。已有邀请时，请打开原链接继续。
                      {isPlatformAdmin &&
                        '你是平台管理员：可以创建组织并签发负责人邀请，无需加入任何组织。'}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                session.tenants.map((tenant) => {
                  const available =
                    tenant.status === 'active' && tenant.membershipStatus === 'active';
                  return (
                    <Button
                      key={tenant.id}
                      variant="secondary"
                      className="h-auto w-full justify-between gap-4 px-4 py-4"
                      disabled={!available || Boolean(busy)}
                      onClick={() => {
                        void enter(tenant.id);
                      }}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
                          <Building2 />
                        </span>
                        <span className="flex min-w-0 flex-col items-start gap-1">
                          <span className="max-w-full truncate">{tenant.name}</span>
                          <span className="text-xs font-normal text-muted-foreground">
                            {roleLabel[tenant.role] ?? '成员'}
                          </span>
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        {!available ? (
                          <Badge variant="secondary">
                            {tenant.status === 'disabled'
                              ? '组织已停用'
                              : tenant.membershipStatus !== 'active'
                                ? '成员资格不可用'
                                : '待领取'}
                          </Badge>
                        ) : (
                          <>
                            <span className="text-xs text-muted-foreground">
                              {busy === tenant.id ? '正在进入…' : '进入'}
                            </span>
                            <ArrowRight data-icon="inline-end" />
                          </>
                        )}
                      </span>
                    </Button>
                  );
                })
              )}
            </CardContent>
          </Card>
          <Button
            variant="ghost"
            disabled={Boolean(busy)}
            onClick={() => {
              void refresh();
            }}
          >
            <RefreshCw data-icon="inline-start" />
            刷新组织列表
          </Button>
        </section>
      </div>
    </main>
  );
}
