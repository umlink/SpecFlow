import { useBlocker, useBeforeUnload, useLocation } from 'react-router';
import type { Location } from 'react-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useState,
  useRef,
  useLayoutEffect,
} from 'react';
import type { ReactNode } from 'react';
import { withoutTaskDialog } from '@/lib/task-navigation';
import { withoutDefectDialog } from '@/lib/defect-navigation';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';

type Surface = 'page' | 'task';
type Registration = {
  dirty: boolean;
  description: string;
  saving?: boolean;
  surface: Surface;
  allowSearchChanges?: boolean;
  allowDefectDialog?: boolean;
};
const SurfaceContext = createContext<Surface>('page');
const NavigationContext = createContext<((id: string, value: Registration | null) => void) | null>(
  null,
);

/** A background editor and a task dialog share one router blocker. */
export function UnsavedNavigationProvider({ children }: { children: ReactNode }) {
  const [registrations, setRegistrations] = useState<Record<string, Registration>>({});
  const register = useCallback((id: string, value: Registration | null) => {
    setRegistrations((previous) => {
      const next = { ...previous };
      if (value) next[id] = value;
      else delete next[id];
      return next;
    });
  }, []);
  return (
    <NavigationContext.Provider value={register}>
      {children}
      <NavigationConfirmation entries={Object.values(registrations)} />
    </NavigationContext.Provider>
  );
}

/** Nested editors, including time entry, belong to the task overlay while it is mounted. */
export function TaskNavigationSurface({ children }: { children: ReactNode }) {
  return <SurfaceContext.Provider value="task">{children}</SurfaceContext.Provider>;
}

export function UnsavedNavigation({
  dirty,
  description = '正文、排期或评论还有未保存输入，离开会丢失本次编辑。',
  saving = false,
  allowSearchChanges = false,
  allowDefectDialog = false,
}: {
  dirty: boolean;
  description?: string;
  saving?: boolean;
  allowSearchChanges?: boolean;
  allowDefectDialog?: boolean;
}) {
  const register = useContext(NavigationContext);
  const surface = useContext(SurfaceContext);
  const id = useId();
  useEffect(() => {
    if (!register) return;
    register(id, { dirty, description, saving, surface, allowSearchChanges, allowDefectDialog });
    return () => register(id, null);
  }, [register, id, dirty, description, saving, surface, allowSearchChanges, allowDefectDialog]);
  return register ? null : (
    <NavigationConfirmation
      entries={[{ dirty, description, saving, surface, allowSearchChanges, allowDefectDialog }]}
    />
  );
}

function leavesSurface(entry: Registration, current: Location, next: Location): boolean {
  if (entry.allowSearchChanges && current.pathname === next.pathname) return false;
  const currentPath = current.pathname + current.search + current.hash;
  const nextPath = next.pathname + next.search + next.hash;
  if (entry.surface === 'task') return currentPath !== nextPath;
  const currentPage = withoutTaskDialog(currentPath);
  const nextPage = withoutTaskDialog(nextPath);
  return entry.allowDefectDialog
    ? withoutDefectDialog(currentPage) !== withoutDefectDialog(nextPage)
    : currentPage !== nextPage;
}

function NavigationConfirmation({ entries }: { entries: Registration[] }) {
  const location = useLocation();
  const dirty = entries.some((entry) => entry.dirty);
  // Router callbacks may still reference the preceding render during a save/delete redirect.
  // Read the registrations committed in this layout pass, never a stale dirty snapshot.
  const committedEntries = useRef(entries);
  useLayoutEffect(() => {
    committedEntries.current = entries;
  }, [entries]);
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    committedEntries.current.some(
      (entry) => entry.dirty && leavesSurface(entry, currentLocation, nextLocation),
    ),
  );
  const affected = entries.filter(
    (entry) =>
      entry.dirty &&
      (blocker.state !== 'blocked' || leavesSurface(entry, location, blocker.location)),
  );
  const saving = affected.some((entry) => entry.saving);
  const description = affected.at(-1)?.description ?? '';
  useBeforeUnload((event) => {
    if (dirty) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  return (
    <Dialog
      open={blocker.state === 'blocked'}
      onOpenChange={(open) => {
        if (!open && blocker.state === 'blocked') blocker.reset();
      }}
    >
      <DialogContent data-unsaved-navigation-confirmation>
        <DialogHeader>
          <DialogTitle>{saving ? '正在保存，请稍候' : '放弃未保存的修改？'}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => blocker.state === 'blocked' && blocker.reset()}>
            继续编辑
          </Button>
          <Button
            variant="destructive"
            disabled={saving}
            onClick={() => blocker.state === 'blocked' && blocker.proceed()}
          >
            放弃并离开
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
