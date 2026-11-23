import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/** A single-line value with the same full-text hint on hover and keyboard focus. */
export function TruncatedText({ text, className }: { text: string; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            className={cn(
              'block min-w-0 truncate text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
              className,
            )}
          />
        }
      >
        {text}
      </TooltipTrigger>
      <TooltipContent className="block max-w-[min(28rem,calc(100vw-2rem))]">
        <span className="block max-h-64 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere]">
          {text}
        </span>
      </TooltipContent>
    </Tooltip>
  );
}
