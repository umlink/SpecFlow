import type { ComponentProps } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/** Shared geometry for menu and search fields, independent of the selected content's icons. */
export function FilterTrigger({
  className,
  children,
  tooltip,
  ...props
}: ComponentProps<typeof Button> & { tooltip?: string }) {
  const button = (
    <Button
      variant="secondary"
      size="sm"
      data-filter-trigger=""
      className={cn(
        'h-7 min-w-0 justify-between gap-2 border-0 px-2.5 py-0 text-[13px] shadow-none has-data-[icon=inline-start]:pl-2.5 has-data-[icon=inline-end]:pr-2.5 [&_[data-status]]:border-0 [&_[data-status]]:bg-transparent! [&_[data-status]]:px-0!',
        className,
      )}
      {...props}
    >
      <span className="flex min-w-0 flex-1 items-center overflow-hidden text-left">{children}</span>
      <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Button>
  );
  if (tooltip === undefined) return button;

  return (
    <Tooltip disabled={!tooltip || props.disabled || props['aria-expanded'] === true}>
      <TooltipTrigger delay={350} render={button} />
      <TooltipContent className="block max-w-[min(28rem,calc(100vw-2rem))]">
        <span className="block max-h-64 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere]">
          {tooltip}
        </span>
      </TooltipContent>
    </Tooltip>
  );
}
