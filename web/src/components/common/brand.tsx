import { Layers3 } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Brand({
  compact = false,
  inverse = false,
}: {
  compact?: boolean;
  inverse?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-xl',
          inverse ? 'bg-primary-foreground text-primary' : 'bg-primary text-primary-foreground',
        )}
      >
        <Layers3 className="size-5" aria-hidden="true" />
      </span>
      {!compact && (
        <span className="flex flex-col text-left">
          <strong className="text-base font-semibold tracking-tight">SpecFlow</strong>
          <span className="text-[10px] tracking-[0.16em] opacity-60">让协作自然发生</span>
        </span>
      )}
    </span>
  );
}
