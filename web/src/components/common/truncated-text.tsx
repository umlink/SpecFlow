import { useRef, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

export function FullTextTooltipContent({
  children,
  side,
}: Pick<ComponentProps<typeof TooltipContent>, 'children' | 'side'>) {
  return (
    <TooltipContent
      role="tooltip"
      side={side}
      className="block max-w-[min(28rem,calc(100vw-2rem))]"
    >
      <ScrollArea
        scrollbarVisibility="scroll"
        viewportClassName="max-h-56"
        contentClassName="whitespace-pre-wrap [overflow-wrap:anywhere]"
      >
        {children}
      </ScrollArea>
    </TooltipContent>
  );
}

/** A single-line value with the same full-text hint on hover and keyboard focus. */
export function TruncatedText({
  text,
  className,
  render,
  children,
  side,
}: {
  text: string;
  className?: string;
  render?: ReactElement;
  children?: ReactNode;
  side?: ComponentProps<typeof TooltipContent>['side'];
}) {
  const trigger = useRef<HTMLElement>(null);
  return (
    <Tooltip
      onOpenChange={(open, details) => {
        const element = trigger.current;
        if (!open || !element) return;
        const fields = element.querySelectorAll('[data-overflow-text]');
        const textNodes = fields.length ? Array.from(fields) : [element];
        if (
          !textNodes.some(
            (field) =>
              field.scrollWidth > field.clientWidth || field.scrollHeight > field.clientHeight,
          )
        )
          details.cancel();
      }}
    >
      <TooltipTrigger
        ref={(element) => {
          trigger.current = element;
        }}
        delay={350}
        className={render ? className : undefined}
        render={
          render ?? (
            <button
              type="button"
              className={cn(
                'block min-w-0 max-w-full truncate text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                className,
              )}
            />
          )
        }
      >
        {children ?? text}
      </TooltipTrigger>
      <FullTextTooltipContent side={side}>{text}</FullTextTooltipContent>
    </Tooltip>
  );
}
