import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CopyForAiButton } from '@/components/business/copy-for-ai-button';
import type { AiWorkItemReference } from '@/lib/ai-work-item-reference';

/**
 * Detail dialogs host the title, property controls, and copy action outside their scrollable body.
 * The defect dialog also provides a slot for related items beside its code.
 * Content without a host renders inline.
 */
const TaskDetailTitleSlotContext = createContext<HTMLElement | null>(null);
const TaskDetailControlsSlotContext = createContext<HTMLElement | null>(null);
const DetailHeaderCopyForAiContext = createContext<HTMLElement | null>(null);
const TaskDetailHeaderRelatedItemsContext = createContext<HTMLElement | null>(null);

export function TaskDetailHeaderSlotsProvider({
  title,
  controls,
  copyForAi,
  relatedItems = null,
  children,
}: {
  title: HTMLElement | null;
  controls: HTMLElement | null;
  copyForAi: HTMLElement | null;
  relatedItems?: HTMLElement | null;
  children: ReactNode;
}) {
  return (
    <TaskDetailTitleSlotContext.Provider value={title}>
      <TaskDetailControlsSlotContext.Provider value={controls}>
        <TaskDetailHeaderRelatedItemsContext.Provider value={relatedItems}>
          <DetailHeaderCopyForAiContext.Provider value={copyForAi}>
            {children}
          </DetailHeaderCopyForAiContext.Provider>
        </TaskDetailHeaderRelatedItemsContext.Provider>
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

export function TaskDetailHeaderRelatedItemsSlot({ children }: { children: ReactNode }) {
  const container = useContext(TaskDetailHeaderRelatedItemsContext);
  return <SlotInto container={container}>{children}</SlotInto>;
}

export function DetailHeaderCopyForAiButton({ reference }: { reference: AiWorkItemReference }) {
  const container = useContext(DetailHeaderCopyForAiContext);
  return (
    <SlotInto container={container}>
      <CopyForAiButton label="复制" successFeedback="button" reference={reference} />
      {reference.type === 'task' && (
        <CopyForAiButton
          label="复制交付审查指令"
          intent="review_delivery"
          successFeedback="button"
          reference={reference}
        />
      )}
    </SlotInto>
  );
}
