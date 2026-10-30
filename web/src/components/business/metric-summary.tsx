import type { LucideIcon } from 'lucide-react';

export interface MetricSummaryItem {
  label: string;
  value: string | number;
  caption: string;
  icon: LucideIcon;
  tone: 'todo' | 'progress' | 'done' | 'danger';
  onSelect?: () => void;
}

/** 工作台与项目概览共用同一套指标外观，选择回调仅用于概览的明细定位。 */
export function MetricSummary({ label, items }: { label: string; items: MetricSummaryItem[] }) {
  return (
    <section
      aria-label={label}
      className="grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-border ring-1 ring-border xl:grid-cols-4"
    >
      {items.map((item) => {
        const content = (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-muted-foreground">{item.label}</span>
              <span
                className="rounded-md p-1.5"
                style={{ backgroundColor: `var(--status-${item.tone}-bg)` }}
              >
                <item.icon
                  className="size-4"
                  aria-hidden="true"
                  style={{ color: `var(--status-${item.tone})` }}
                />
              </span>
            </div>
            <strong
              className="text-3xl font-semibold tabular-nums"
              style={item.tone === 'danger' ? { color: 'var(--status-danger)' } : undefined}
            >
              {item.value}
            </strong>
            <p className="text-xs text-muted-foreground">{item.caption}</p>
          </>
        );
        const className = 'flex min-w-0 flex-col gap-2 bg-card p-4 text-left';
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
