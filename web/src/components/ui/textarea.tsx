import * as React from 'react';
import { cn } from 'cn';

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'flex field-sizing-content min-h-16 w-full rounded-lg border border-field-border bg-field-surface px-2.5 py-2 text-base transition-colors outline-none placeholder:text-muted-foreground data-[slot=textarea]:focus:control-focus disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:[--control-focus-color:var(--destructive)] md:text-sm dark:disabled:bg-input/80',
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
