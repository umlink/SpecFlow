import type { ComponentProps } from 'react';
import { cn } from 'cn';

export function IterationSection({ className, ...props }: ComponentProps<'section'>) {
  return (
    <section className={cn('flex min-w-0 flex-col gap-4 border-b py-4', className)} {...props} />
  );
}
export function IterationSectionHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-col gap-1', className)} {...props} />;
}
export function IterationSectionTitle({ className, children, ...props }: ComponentProps<'h2'>) {
  return (
    <h2
      className={cn('border-l-4 border-primary pl-3 text-sm leading-snug font-semibold', className)}
      {...props}
    >
      {children}
    </h2>
  );
}
export function IterationSectionDescription({ className, ...props }: ComponentProps<'p'>) {
  return (
    <p className={cn('text-xs leading-relaxed text-muted-foreground', className)} {...props} />
  );
}
export function IterationSectionContent({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('min-w-0', className)} {...props} />;
}
