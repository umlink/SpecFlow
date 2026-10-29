import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Burndown } from './schemas';

/**
 * Task-count burndown for the current execution segment (B-05): the actual line
 * may rise on scope changes and the ideal line targets zero at planned end.
 */
export function BurndownChart({ burndown }: { burndown: Burndown }) {
  const dates = new Set<string>([
    ...burndown.points.map((point) => point.date),
    ...burndown.idealPoints.map((point) => point.date),
  ]);
  const idealByDate = new Map(
    burndown.idealPoints.map((point) => [point.date, point.remaining] as const),
  );
  const data = [...dates].sort().map((date) => ({
    date,
    remaining: burndown.points.find((point) => point.date === date)?.remaining ?? null,
    ideal: idealByDate.get(date) ?? null,
  }));
  return (
    <div className="h-64 w-full" role="img" aria-label="任务数燃尽图：实际剩余与理想线">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: -16 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis
            dataKey="date"
            tickFormatter={(value: string) => value.slice(5)}
            tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
            stroke="var(--border)"
          />
          <YAxis
            allowDecimals={false}
            tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
            stroke="var(--border)"
          />
          <Tooltip
            contentStyle={{
              backgroundColor: 'var(--popover)',
              border: '1px solid var(--border)',
              borderRadius: 8,
              fontSize: 12,
            }}
            formatter={(value) => [value, '剩余任务']}
          />
          <Line
            type="monotone"
            dataKey="remaining"
            name="实际剩余"
            stroke="var(--chart-1)"
            strokeWidth={2}
            dot={false}
            connectNulls={false}
          />
          <Line
            type="monotone"
            dataKey="ideal"
            name="理想线"
            stroke="var(--muted-foreground)"
            strokeDasharray="4 4"
            strokeWidth={1.5}
            dot={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
