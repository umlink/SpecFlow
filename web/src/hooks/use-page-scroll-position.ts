import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import { NavigationType, useLocation, useNavigationType } from 'react-router';

export const PageScrollPositionsContext = createContext<Map<string, number> | null>(null);
export const pageScrollReturnState = { restorePageScroll: true } as const;

export function usePageScrollPosition() {
  const location = useLocation();
  const { pathname, hash, key } = location;
  const isHistoryNavigation = useNavigationType() === NavigationType.Pop;
  const sharedPositions = useContext(PageScrollPositionsContext);
  const [localPositions] = useState(() => new Map<string, number>());
  const positions = sharedPositions ?? localPositions;
  const viewportRef = useRef<HTMLDivElement>(null);
  const previousPath = useRef<string | null>(null);
  const returnState: unknown = location.state;
  const isReturn =
    typeof returnState === 'object' &&
    returnState !== null &&
    'restorePageScroll' in returnState &&
    returnState.restorePageScroll === true;

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const changedPage = previousPath.current !== pathname;
    previousPath.current = pathname;
    const savedPosition = isHistoryNavigation ? positions.get(key) : positions.get(pathname);
    const target = !hash && (isHistoryNavigation || isReturn) ? (savedPosition ?? 0) : 0;
    let pendingRestore: MutationObserver | undefined;
    let restoreTimeout: number | undefined;
    const stopRestoring = () => {
      pendingRestore?.disconnect();
      pendingRestore = undefined;
      window.clearTimeout(restoreTimeout);
    };
    const savePosition = () => {
      if (pendingRestore) return;
      positions.set(key, viewport.scrollTop);
      positions.set(pathname, viewport.scrollTop);
    };

    if (changedPage) {
      viewport.scrollTop = target;
      // A loading skeleton can be shorter than the page we are returning to.
      if (viewport.scrollTop < target - 1) {
        pendingRestore = new MutationObserver(() => {
          viewport.scrollTop = target;
          if (viewport.scrollTop < target - 1) return;
          stopRestoring();
          savePosition();
        });
        pendingRestore.observe(viewport, { childList: true, subtree: true });
        restoreTimeout = window.setTimeout(stopRestoring, 3000);
      }
    }
    savePosition();
    viewport.addEventListener('scroll', savePosition);
    viewport.addEventListener('wheel', stopRestoring, { passive: true });
    viewport.addEventListener('pointerdown', stopRestoring);
    viewport.addEventListener('keydown', stopRestoring);
    return () => {
      stopRestoring();
      viewport.removeEventListener('scroll', savePosition);
      viewport.removeEventListener('wheel', stopRestoring);
      viewport.removeEventListener('pointerdown', stopRestoring);
      viewport.removeEventListener('keydown', stopRestoring);
    };
  }, [hash, isHistoryNavigation, isReturn, key, pathname, positions]);

  return viewportRef;
}
