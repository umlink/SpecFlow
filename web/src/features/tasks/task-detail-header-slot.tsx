import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * The task dialog hosts fixed header/footer regions outside the scrollable
 * detail body. The body owns the task data, so it renders the task title, the
 * compact property controls and the footer summary through these slots;
 * standalone pages without a host simply render inline.
 */
const TaskDetailTitleSlotContext = createContext<HTMLElement | null>(null);
const TaskDetailControlsSlotContext = createContext<HTMLElement | null>(null);
const TaskDetailFooterSlotContext = createContext<HTMLElement | null>(null);

export function TaskDetailHeaderSlotsProvider({
  title,
  controls,
  footer,
  children,
}: {
  title: HTMLElement | null;
  controls: HTMLElement | null;
  footer: HTMLElement | null;
  children: ReactNode;
}) {
  return (
    <TaskDetailTitleSlotContext.Provider value={title}>
      <TaskDetailControlsSlotContext.Provider value={controls}>
        <TaskDetailFooterSlotContext.Provider value={footer}>
          {children}
        </TaskDetailFooterSlotContext.Provider>
      </TaskDetailControlsSlotContext.Provider>
    </TaskDetailTitleSlotContext.Provider>
  );
}

function SlotInto({ container, children }: { container: HTMLElement | null; children: ReactNode }) {
  if (!container) return <>{children}</>;
  return createPortal(children, container);
}

export function TaskDetailTitleSlot({ children }: { children: ReactNode }) {
  const container = useContext(TaskDetailTitleSlotContext);
  return <SlotInto container={container}>{children}</SlotInto>;
}

export function TaskDetailControlsSlot({ children }: { children: ReactNode }) {
  const container = useContext(TaskDetailControlsSlotContext);
  return <SlotInto container={container}>{children}</SlotInto>;
}

export function TaskDetailFooterSlot({ children }: { children: ReactNode }) {
  const container = useContext(TaskDetailFooterSlotContext);
  return <SlotInto container={container}>{children}</SlotInto>;
}
