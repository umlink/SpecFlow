import type { ComponentProps } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Shared geometry for menu and search filters, independent of the selected content's icons. */
export function FilterTrigger({ className, children, ...props }: ComponentProps<typeof Button>) {
  return (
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
}
