import { PageScrollArea } from '@/components/common/page-scroll-area';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { TaskDetailDialogHost } from '@/features/tasks';
import { DefectDetailDialogHost } from '@/features/defects';
import { PageScrollPositionsContext } from '@/hooks/use-page-scroll-position';
import { UnsavedNavigationProvider } from '@/hooks/use-unsaved-navigation';
import { useState, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import {
  Building2,
  Check,
  CircleHelp,
  KeyRound,
  LogOut,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { Brand } from '@/components/common/brand';
import { AppearanceSettings } from '@/components/common/appearance-settings';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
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
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import {
  useSession,
  getSessionSnapshot,
  logoutSession,
  switchTenantSession,
} from '@/lib/auth/session';
import { ApiError } from '@/lib/api/client';
import { paths } from '@/lib/paths';
import { NotificationNavItem } from '@/features/notifications/notification-nav-item';
import { SettingsNavItem } from '@/features/settings/settings-nav-item';
import { SearchNavItem } from '@/features/search/search-nav-item';
import { ChangePasswordDialog } from '@/features/account/change-password-dialog';
import { developerAccessRoute, workspaceNavigation } from '../navigation';
import { ConnectionNotice } from './session-gates';
import { cn } from '@/lib/utils';

function subscribeWide(listener: () => void) {
  const media = window.matchMedia('(min-width: 1280px)');
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}
const isWide = () => window.matchMedia('(min-width: 1280px)').matches;
function WorkspaceSidebar() {
  const { state, isMobile, openMobile, setOpenMobile, toggleSidebar } = useSidebar();
  const { tenantId = '' } = useParams();
  const location = useLocation();
  const collapsed = state === 'collapsed' && !isMobile;
  const toggleLabel = collapsed ? '展开侧边栏' : isMobile ? '关闭侧边栏' : '收起侧边栏';
  return (
    <Sidebar
      collapsible="icon"
      className={cn(
        'group-data-[collapsible=icon]:[&_[data-workspace-sidebar-icon]]:size-10!',
        'group-data-[collapsible=icon]:[&_[data-workspace-sidebar-icon]]:justify-center',
        'group-data-[collapsible=icon]:[&_[data-workspace-sidebar-icon]]:rounded-lg',
        'group-data-[collapsible=icon]:[&_[data-workspace-sidebar-icon]]:bg-sidebar-accent',
        'group-data-[collapsible=icon]:[&_[data-workspace-sidebar-icon]:hover]:bg-sidebar-foreground/8',
        'group-data-[collapsible=icon]:[&_[data-workspace-sidebar-icon]>svg]:size-[18px]!',
      )}
    >
      <SidebarHeader className="h-16 shrink-0 flex-row items-center justify-between border-b border-sidebar-border px-4 py-0 group-data-[collapsible=icon]:justify-center">
        {!collapsed && (
          <Link to={paths.workbench(tenantId)} aria-label="SpecFlow 工作台">
            <Brand />
          </Link>
        )}
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                data-workspace-sidebar-icon=""
                aria-label={toggleLabel}
                aria-expanded={isMobile ? openMobile : !collapsed}
                onClick={toggleSidebar}
              />
            }
          >
            {collapsed ? (
              <PanelLeftOpen aria-hidden="true" />
            ) : (
              <PanelLeftClose aria-hidden="true" />
            )}
          </TooltipTrigger>
          <TooltipContent side={collapsed ? 'right' : 'bottom'}>{toggleLabel}</TooltipContent>
        </Tooltip>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>工作空间</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:gap-2">
              {workspaceNavigation.map((item) => (
                <SidebarMenuItem key={item.id}>
                  <SidebarMenuButton
                    tooltip={item.label}
                    data-workspace-sidebar-icon=""
                    isActive={item.active(location.pathname, location.search)}
                    className="data-active:bg-theme-soft data-active:text-theme-emphasis"
                    render={<Link to={item.to(tenantId)} />}
                    onClick={() => setOpenMobile(false)}
                  >
                    <item.icon />
                    <span className="group-data-[collapsible=icon]:sr-only">{item.label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
              <SearchNavItem />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <WorkspaceUserMenu />
      </SidebarFooter>
    </Sidebar>
  );
}
/** 侧栏左下角的账号小窗：组织切换、设置、外观、帮助与退出集中在此。 */
function WorkspaceUserMenu() {
  const session = useSession();
  const location = useLocation();
  const { tenantId = '' } = useParams();
  const navigate = useNavigate();
  const { state, isMobile, setOpenMobile } = useSidebar();
  const collapsed = state === 'collapsed' && !isMobile;
  const [open, setOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    message: string;
    type: 'error' | 'warning';
  } | null>(null);
  const notification = <NotificationNavItem onNavigate={() => setOpenMobile(false)} />;
  const tenant = session.tenants.find((item) => item.id === tenantId);
  async function switchOrganization(id: string) {
    if (busy || id === tenantId) return;
    setBusy(true);
    setFeedback(null);
    try {
      await switchTenantSession(id);
      setOpen(false);
      await navigate(paths.workbench(id));
    } catch (error: unknown) {
      const currentSession = getSessionSnapshot();
      // ConnectionNotice owns the same session failure so one result is not announced twice.
      if (currentSession.status === 'unavailable' && currentSession.error === error) return;
      setFeedback({
        type: 'error',
        message: error instanceof ApiError ? error.message : '切换组织未完成，请重试。',
      });
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    setFeedback(null);
    try {
      await logoutSession();
      setOpen(false);
      await navigate(paths.login, { replace: true });
    } catch (error: unknown) {
      const currentSession = getSessionSnapshot();
      // ConnectionNotice owns the same session failure so one result is not announced twice.
      if (currentSession.status === 'unavailable' && currentSession.error === error) return;
      setFeedback({
        type:
          error instanceof ApiError && error.status !== null && error.status < 500
            ? 'error'
            : 'warning',
        message: error instanceof ApiError ? error.message : '退出结果未确认，请检查连接后重试。',
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <SidebarMenu className="group-data-[collapsible=icon]:items-center">
      <SidebarMenuItem className="flex items-center gap-1 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:gap-2">
        {collapsed && notification}
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                tooltip="账号与组织"
                size="lg"
                aria-label="账号与组织"
                className="min-w-0 flex-1 overflow-visible group-data-[collapsible=icon]:size-10! group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:p-1!"
              />
            }
          >
            <Avatar>
              <AvatarFallback>{session.user?.displayName.slice(0, 1) ?? '我'}</AvatarFallback>
            </Avatar>
            <span className="flex-1 truncate text-left text-sm font-medium group-data-[collapsible=icon]:hidden">
              {session.user?.displayName}
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-56 max-w-[calc(100vw-1rem)]"
            side={collapsed ? 'right' : 'top'}
            align="start"
            sideOffset={8}
          >
            {/* 非分组标题，普通容器即可；Menu.Label 必须位于 Menu.Group 内。 */}
            <div className="flex items-center gap-2 px-2 py-1.5">
              <Avatar>
                <AvatarFallback>{session.user?.displayName.slice(0, 1) ?? '我'}</AvatarFallback>
              </Avatar>
              <span className="grid min-w-0 leading-tight">
                <span className="truncate text-sm font-medium">{session.user?.displayName}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {session.user?.email}
                </span>
              </span>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger disabled={busy}>
                  <Building2 />
                  <span className="truncate">{tenant?.name ?? '选择组织'}</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-64">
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
                  <DropdownMenuSeparator />
                  <DropdownMenuItem render={<Link to={paths.organizations} />}>
                    查看全部组织
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem
                render={<Link to={developerAccessRoute.to(tenantId)} />}
                aria-current={
                  location.pathname === developerAccessRoute.to(tenantId) ? 'page' : undefined
                }
                onClick={() => {
                  setOpen(false);
                  setOpenMobile(false);
                }}
              >
                <developerAccessRoute.icon />
                {developerAccessRoute.title}
              </DropdownMenuItem>
              <SettingsNavItem
                disabled={busy}
                onNavigate={() => {
                  setOpen(false);
                  setOpenMobile(false);
                }}
              />
              <DropdownMenuItem
                onClick={() => {
                  setOpen(false);
                  setAppearanceOpen(true);
                }}
              >
                <Palette />
                外观设置
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setOpen(false);
                  setHelpOpen(true);
                }}
              >
                <CircleHelp />
                使用帮助
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setOpen(false);
                  setPasswordOpen(true);
                }}
              >
                <KeyRound />
                修改密码
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={busy}
              className="text-destructive hover:text-destructive"
              onClick={() => {
                void logout();
              }}
            >
              <LogOut />
              退出登录
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {!collapsed && notification}
      </SidebarMenuItem>
      <FeedbackDialog
        type={feedback?.type}
        message={feedback?.message}
        eventKey={feedback}
        onClose={() => setFeedback(null)}
      />
      <AppearanceSettings open={appearanceOpen} onOpenChange={setAppearanceOpen} />
      <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>需要帮助？</DialogTitle>
          </DialogHeader>
          <p className="text-sm leading-6 text-muted-foreground">
            组织权限请联系组织管理员；账号恢复请联系平台管理员。
          </p>
        </DialogContent>
      </Dialog>
    </SidebarMenu>
  );
}
export function WorkspaceLayout() {
  const [pageScrollPositions] = useState(() => new Map<string, number>());
  return (
    <PageScrollPositionsContext value={pageScrollPositions}>
      <WorkspaceLayoutContent />
    </PageScrollPositionsContext>
  );
}

function WorkspaceLayoutContent() {
  const wide = useSyncExternalStore(subscribeWide, isWide, () => true);
  const [manual, setManual] = useState<boolean | null>(null);
  const location = useLocation();
  const isProjectWorkspace = /^\/organizations\/[^/]+\/projects\/[^/]+(?:\/|$)/.test(
    location.pathname,
  );
  const isNotificationList = /^\/organizations\/[^/]+\/notifications\/?$/.test(location.pathname);
  const isSettingsPage = /^\/organizations\/[^/]+\/settings\/?$/.test(location.pathname);
  // 设置与接入页通铺可用宽度；其余非项目页面保留 1440px 阅读上限。
  const isFullWidthPage = /^\/organizations\/[^/]+\/(?:settings|ai|developer-access)(?:\/|$)/.test(
    location.pathname,
  );
  const content = (
    <>
      <ConnectionNotice />
      <Outlet />
    </>
  );
  return (
    <UnsavedNavigationProvider>
      <SidebarProvider
        className="h-svh max-h-svh overflow-hidden"
        open={manual ?? wide}
        onOpenChange={setManual}
        style={{ '--sidebar-width': '15rem', '--sidebar-width-icon': '4rem' } as CSSProperties}
      >
        <WorkspaceSidebar />
        <SidebarInset className="h-full min-h-0 min-w-0 overflow-hidden">
          {/* 移动端使用主页面触发器打开侧栏抽屉。 */}
          <header className="flex h-14 shrink-0 items-center px-4 md:hidden">
            <SidebarTrigger aria-label="打开侧边栏" />
          </header>
          <div id="main-content" className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {isProjectWorkspace ? (
              content
            ) : (
              <PageScrollArea
                className="min-h-0 flex-1"
                contentClassName="h-full"
                scrollbarVisibility="scroll"
              >
                <div
                  className={cn(
                    'mx-auto flex w-full flex-col gap-4 p-4 md:p-6',
                    isNotificationList || isSettingsPage ? 'h-full min-h-0' : 'min-h-full',
                    isNotificationList && 'overflow-hidden',
                    !isFullWidthPage && 'max-w-[1440px]',
                  )}
                >
                  {content}
                </div>
              </PageScrollArea>
            )}
            <TaskDetailDialogHost />
            <DefectDetailDialogHost />
          </div>
        </SidebarInset>
      </SidebarProvider>
    </UnsavedNavigationProvider>
  );
}
