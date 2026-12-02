import type { ComponentProps } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import {
  tableCellChevronClassName,
  tableCellTriggerClassName,
} from '@/components/ui/table-cell-trigger-styles';
import { Tooltip, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { FullTextTooltipContent } from './truncated-text';

/** Shared geometry for menu and search fields, independent of the selected content's icons. */
export function FilterTrigger({
  className,
  children,
  tooltip,
  pending = false,
  inline = false,
  ...props
}: ComponentProps<typeof Button> & { tooltip?: string; pending?: boolean; inline?: boolean }) {
  const button = (
    <Button
      variant="secondary"
      size="sm"
      data-filter-trigger=""
      className={cn(
        'h-7 w-fit min-w-0 max-w-full justify-between gap-2 border-field-border bg-field-surface px-2.5 py-0 text-[13px] shadow-none hover:bg-field-surface-hover focus:control-focus focus-visible:ring-0 aria-expanded:bg-field-surface aria-expanded:control-focus has-data-[icon=inline-start]:pl-2.5 has-data-[icon=inline-end]:pr-2.5 [&_[data-status]]:border-0 [&_[data-status]]:bg-transparent! [&_[data-status]]:px-0!',
        inline && tableCellTriggerClassName,
        className,
      )}
      {...props}
      disabled={pending || props.disabled}
      aria-busy={pending || props['aria-busy']}
    >
      <span className="flex min-w-0 flex-1 items-center overflow-hidden text-left">{children}</span>
      {pending ? (
        <Spinner className="size-3.5 shrink-0 text-muted-foreground" aria-label="更新中" />
      ) : (
        <ChevronDown
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground',
            inline && tableCellChevronClassName,
          )}
          aria-hidden="true"
        />
      )}
    </Button>
  );
  if (tooltip === undefined) return button;

  return (
    <Tooltip disabled={!tooltip || props.disabled || props['aria-expanded'] === true}>
      <TooltipTrigger delay={350} render={button} />
      <FullTextTooltipContent>{tooltip}</FullTextTooltipContent>
    </Tooltip>
  );
}
