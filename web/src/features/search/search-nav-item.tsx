import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { Search } from 'lucide-react';
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar';
import { SearchCommand } from './search-command';

/** Sidebar entry plus the global Ctrl/Cmd + K shortcut. */
export function SearchNavItem() {
  const { tenantId = '' } = useParams();
  const { setOpenMobile } = useSidebar();
  const [open, setOpen] = useState(false);
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl+K';
  useEffect(() => {
    function handler(event: KeyboardEvent): void {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((value) => !value);
      }
    }
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);
  return (
    <>
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip={`全局搜索（${shortcut}）`}
          data-workspace-sidebar-icon=""
          onClick={() => {
            setOpenMobile(false);
            setOpen(true);
          }}
        >
          <Search />
          <span className="group-data-[collapsible=icon]:sr-only">全局搜索</span>
          <kbd className="ml-auto rounded border px-1 text-[10px] text-muted-foreground group-data-[collapsible=icon]:hidden">
            {shortcut}
          </kbd>
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SearchCommand tenantId={tenantId} open={open} onOpenChange={setOpen} />
    </>
  );
}
