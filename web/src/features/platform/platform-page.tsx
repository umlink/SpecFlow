import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ShieldCheck } from 'lucide-react';
import { Brand } from '@/components/common/brand';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { logoutSession, useSession } from '@/lib/auth/session';
import { paths } from '@/lib/paths';
import { PlatformAuditPanel } from './platform-audit-panel';
import { PlatformRecoveryPanel } from './platform-recovery-panel';
import { PlatformTenantsPanel } from './platform-tenants-panel';
import { PlatformDeveloperGuidesPanel } from './platform-developer-guides-panel';

const tabIds = ['tenants', 'recovery', 'audit', 'developer-guides'] as const;
type PlatformTab = (typeof tabIds)[number];

export function PlatformPage() {
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const [signingOut, setSigningOut] = useState(false);
  const raw = params.get('tab') ?? 'tenants';
  const tab: PlatformTab = (tabIds as readonly string[]).includes(raw)
    ? (raw as PlatformTab)
    : 'tenants';
  const isPlatformAdmin = session.user?.platformRole === 'platform_admin';

  async function exit(): Promise<void> {
    setSigningOut(true);
    await logoutSession().catch(() => undefined);
    window.location.assign(paths.login);
  }

  return (
    <main className="min-h-svh bg-muted/30 px-6 py-10">
      <div className="mx-auto flex max-w-6xl flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link to={paths.home} aria-label="AIFlow 首页">
              <Brand />
            </Link>
            <span className="rounded-full bg-foreground/5 px-2.5 py-1 text-xs text-muted-foreground">
              平台管理
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">{session.user?.displayName}</span>
            <Button
              variant="ghost"
              disabled={signingOut}
              onClick={() => {
                void exit();
              }}
            >
              退出登录
            </Button>
          </div>
        </header>
        {isPlatformAdmin ? (
          <>
            <div className="flex flex-col gap-2">
              <h1 className="text-[18px] leading-8 font-semibold tracking-tight">平台管理</h1>
              <p className="text-sm text-muted-foreground">
                管理组织生命周期、账号恢复与公共接入教程，不读取组织业务内容。
              </p>
            </div>
            <Tabs
              value={tab}
              onValueChange={(value) =>
                setParams((previous) => {
                  const next = new URLSearchParams(previous);
                  if (value === 'tenants') next.delete('tab');
                  else next.set('tab', String(value));
                  return next;
                })
              }
            >
              <TabsList variant="line" className="h-auto">
                <TabsTrigger value="tenants">组织</TabsTrigger>
                <TabsTrigger value="recovery">账号恢复</TabsTrigger>
                <TabsTrigger value="audit">平台审计</TabsTrigger>
                <TabsTrigger value="developer-guides">接入教程</TabsTrigger>
              </TabsList>
            </Tabs>
            {tab === 'tenants' ? (
              <PlatformTenantsPanel />
            ) : tab === 'recovery' ? (
              <PlatformRecoveryPanel />
            ) : tab === 'developer-guides' ? (
              <PlatformDeveloperGuidesPanel />
            ) : (
              <PlatformAuditPanel />
            )}
          </>
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ShieldCheck />
              </EmptyMedia>
              <EmptyTitle>仅平台管理员可访问</EmptyTitle>
              <EmptyDescription>
                当前账号是普通用户。组织内的管理工作请由该组织的 Owner 或 Admin 在组织设置中完成。
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button render={<Link to={paths.organizations} />} nativeButton={false}>
                返回组织列表
              </Button>
            </EmptyContent>
          </Empty>
        )}
      </div>
    </main>
  );
}
