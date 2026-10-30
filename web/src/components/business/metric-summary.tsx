import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface MetricSummaryItem {
  label: string;
  value: string | number;
  unit?: string;
  caption: string;
  icon: LucideIcon;
  tone: 'todo' | 'progress' | 'done' | 'danger';
  onSelect?: () => void;
}

/** 项目概览的轻量指标摘要，选择回调用于定位对应明细区域。 */
export function MetricSummary({ label, items }: { label: string; items: MetricSummaryItem[] }) {
  return (
    <section aria-label={label} className="grid grid-cols-2 gap-y-6 border-b pb-7 sm:grid-cols-4">
      {items.map((item, index) => {
        const content = (
          <>
            <span className="text-[13px] font-semibold text-foreground">{item.label}</span>
            <strong
              className="text-3xl font-semibold tracking-tight tabular-nums"
              style={item.tone === 'danger' ? { color: 'var(--status-danger)' } : undefined}
            >
              {item.value}
              {item.unit && (
                <span className="ml-1.5 text-xs font-normal tracking-normal text-muted-foreground">
                  {item.unit}
                </span>
              )}
            </strong>
            <p className="text-xs text-muted-foreground">{item.caption}</p>
          </>
        );
        const className = cn(
          'flex min-w-0 flex-col gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring',
          index % 2 === 1 && 'border-l pl-5',
          index > 0 && 'sm:border-l sm:pl-6',
          index < items.length - 1 && 'pr-3',
        );
        return item.onSelect ? (
          <button type="button" key={item.label} className={className} onClick={item.onSelect}>
            {content}
          </button>
        ) : (
          <div key={item.label} className={className}>
            {content}
          </div>
        );
      })}
    </section>
  );
}
