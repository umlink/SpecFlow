import type { ComponentProps } from 'react';
import { ScrollArea as ScrollAreaPrimitive } from '@base-ui/react/scroll-area';
import { cn } from '@/lib/utils';

type ScrollAreaProps = ComponentProps<'div'> & {
  viewportClassName?: string;
  contentClassName?: string;
  viewportProps?: Omit<ComponentProps<'div'>, 'children' | 'className' | 'style'> & {
    [attribute: `data-${string}`]: string | number | boolean | undefined;
  };
  orientation?: 'vertical' | 'horizontal' | 'both';
};

/** Overlay scrollbars appear on hover, focus or scrolling without changing content width. */
export function ScrollArea({
  className,
  viewportClassName,
  contentClassName,
  viewportProps,
  orientation = 'vertical',
  children,
  ...props
}: ScrollAreaProps) {
  return (
    <ScrollAreaPrimitive.Root
      data-slot="scroll-area"
      className={cn('relative flex min-h-0 min-w-0 flex-col overflow-hidden', className)}
      {...props}
    >
      <ScrollAreaPrimitive.Viewport
        {...viewportProps}
        data-slot="scroll-area-viewport"
        style={{
          overflowX: orientation === 'vertical' ? 'hidden' : 'scroll',
          overflowY: orientation === 'horizontal' ? 'hidden' : 'scroll',
        }}
        className={cn(
          'peer/scroll-area-viewport min-h-0 min-w-0 flex-1 overscroll-contain rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          viewportClassName,
        )}
      >
        <ScrollAreaPrimitive.Content
          className={contentClassName}
          style={orientation === 'vertical' ? { minWidth: 0 } : undefined}
        >
          {children}
        </ScrollAreaPrimitive.Content>
      </ScrollAreaPrimitive.Viewport>
      {(orientation === 'vertical' || orientation === 'both') && (
        <ScrollBar orientation="vertical" />
      )}
      {(orientation === 'horizontal' || orientation === 'both') && (
        <ScrollBar orientation="horizontal" />
      )}
      {orientation === 'both' && <ScrollAreaPrimitive.Corner />}
    </ScrollAreaPrimitive.Root>
  );
}

function ScrollBar({ orientation }: { orientation: 'vertical' | 'horizontal' }) {
  return (
    <ScrollAreaPrimitive.Scrollbar
      data-slot="scroll-area-scrollbar"
      orientation={orientation}
      className={cn(
        'pointer-events-none z-10 flex touch-none select-none p-0.5 opacity-0 transition-opacity duration-150 data-hovering:pointer-events-auto data-hovering:opacity-100 peer-focus-within/scroll-area-viewport:pointer-events-auto peer-focus-within/scroll-area-viewport:opacity-100 data-scrolling:pointer-events-auto data-scrolling:opacity-100 motion-reduce:transition-none',
        orientation === 'vertical' ? 'w-2.5 justify-center' : 'h-2.5 items-center',
      )}
    >
      <ScrollAreaPrimitive.Thumb
        className={cn(
          'rounded-full bg-muted-foreground/50',
          orientation === 'vertical' ? 'w-full' : 'h-full',
        )}
      />
    </ScrollAreaPrimitive.Scrollbar>
  );
}
