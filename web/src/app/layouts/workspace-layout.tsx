import { useState, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { Building2, Check, ChevronDown, CircleHelp, LogOut, UserRound } from 'lucide-react';
import { Brand } from '@/components/common/brand';
import { AppearanceSettings } from '@/components/common/appearance-settings';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { Separator } from '@/components/ui/separator';
import { useSession, logoutSession, switchTenantSession } from '@/lib/auth/session';
import { ApiError } from '@/lib/api/client';
import { paths } from '@/lib/paths';
import { workspaceNavigation } from '../navigation';
import { ConnectionNotice } from './session-gates';

function subscribeWide(listener: () => void) {
  const media = window.matchMedia('(min-width: 1280px)');
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}
const isWide = () => window.matchMedia('(min-width: 1280px)').matches;
function WorkspaceSidebar() {
  const { state, isMobile, setOpenMobile } = useSidebar();
  const { tenantId = '' } = useParams();
  const location = useLocation();
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="px-4 py-5">
        <Link to={paths.workbench(tenantId)} aria-label="AIFlow 工作台">
          <Brand compact={state === 'collapsed' && !isMobile} />
        </Link>
      </SidebarHeader>
      <SidebarSeparator />
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>工作空间</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {workspaceNavigation.map((item) => (
                <SidebarMenuItem key={item.id}>
                  <SidebarMenuButton
                    tooltip={item.label}
                    isActive={item.active(location.pathname, location.search)}
                    className="data-active:bg-theme-soft data-active:text-theme-emphasis"
                    render={<Link to={item.to(tenantId)} />}
                    onClick={() => setOpenMobile(false)}
                  >
                    <item.icon />
                    <span>{item.label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <Dialog>
              <DialogTrigger render={<SidebarMenuButton tooltip="使用帮助" />}>
                <CircleHelp />
                <span>使用帮助</span>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>需要帮助？</DialogTitle>
                  <DialogDescription>
                    工作台会汇总你在当前组织中负责的有效任务和需求。点击事项查看详情；切换组织会重新加载对应的工作内容。
                  </DialogDescription>
                </DialogHeader>
                <p className="text-sm leading-6 text-muted-foreground">
                  组织权限请联系组织管理员；账号恢复请联系平台管理员。
                </p>
              </DialogContent>
            </Dialog>
          </SidebarMenuItem>
        </SidebarMenu>
        <p className="px-2 py-2 text-[10px] tracking-wide text-muted-foreground group-data-[collapsible=icon]:hidden">
          AIFlow · 清晰协作，持续向前
        </p>
      </SidebarFooter>
    </Sidebar>
  );
}
export function WorkspaceLayout() {
  const session = useSession();
  const { tenantId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const wide = useSyncExternalStore(subscribeWide, isWide, () => true);
  const [manual, setManual] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const tenant = session.tenants.find((item) => item.id === tenantId);
  const current = workspaceNavigation.find((item) =>
    item.active(location.pathname, location.search),
  );
  async function switchOrganization(id: string) {
    if (busy || id === session.tenantId) return;
    setBusy(true);
    setMessage(null);
    try {
      await switchTenantSession(id);
      await navigate(paths.workbench(id));
    } catch (error: unknown) {
      setMessage(error instanceof ApiError ? error.message : '切换组织未完成，请重试。');
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    setMessage(null);
    try {
      await logoutSession();
      await navigate(paths.login, { replace: true });
    } catch (error: unknown) {
      setMessage(error instanceof ApiError ? error.message : '退出结果未确认，请检查连接后重试。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <SidebarProvider
      open={manual ?? wide}
      onOpenChange={setManual}
      style={{ '--sidebar-width': '15rem', '--sidebar-width-icon': '4rem' } as CSSProperties}
    >
      <WorkspaceSidebar />
      <SidebarInset className="min-w-0">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b px-4 md:px-6">
          <SidebarTrigger aria-label="切换侧边栏" />
          <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-4" />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" disabled={busy} />}
              aria-label="切换组织"
            >
              <Building2 data-icon="inline-start" />
              <span className="max-w-32 truncate sm:max-w-60">{tenant?.name ?? '选择组织'}</span>
              <ChevronDown data-icon="inline-end" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-72" align="start">
              <DropdownMenuGroup>
                <DropdownMenuLabel>我的组织</DropdownMenuLabel>
                {session.tenants.map((item) => (
                  <DropdownMenuItem
                    key={item.id}
                    disabled={
                      busy || item.status !== 'active' || item.membershipStatus !== 'active'
                    }
                    onClick={() => {
                      void switchOrganization(item.id);
                    }}
                  >
                    <Building2 />
                    <span className="flex-1 truncate">{item.name}</span>
                    {item.id === tenantId ? (
                      <Check />
                    ) : item.status !== 'active' || item.membershipStatus !== 'active' ? (
                      <Badge variant="secondary">不可用</Badge>
                    ) : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem render={<Link to={paths.organizations} />}>
                  查看全部组织
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="hidden text-xs text-muted-foreground sm:inline">/</span>
          <span className="hidden text-xs text-muted-foreground sm:inline">{current?.label}</span>
          <div className="ml-auto flex items-center gap-3">
            <AppearanceSettings />
            <span className="hidden max-w-48 truncate text-xs text-muted-foreground lg:inline">
              你好，{session.user?.displayName}
            </span>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="ghost" size="icon" />}
                aria-label="账号菜单"
              >
                <Avatar>
                  <AvatarFallback>{session.user?.displayName.slice(0, 1) ?? '我'}</AvatarFallback>
                </Avatar>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-60" align="end">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{session.user?.displayName}</DropdownMenuLabel>
                  <DropdownMenuItem disabled>
                    <UserRound />
                    <span className="truncate">{session.user?.email}</span>
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    disabled={busy}
                    onClick={() => {
                      void logout();
                    }}
                  >
                    <LogOut />
                    退出登录
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <div
          id="main-content"
          className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 p-4 pb-10 md:p-6"
        >
          <ConnectionNotice />
          {message && (
            <Alert variant="destructive">
              <AlertTitle>操作未完成</AlertTitle>
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
