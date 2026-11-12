import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ProjectDashboard } from './schemas';
import { formatHours } from './format';
import { ScrollArea } from '@/components/ui/scroll-area';

export function OverviewTimeTrend({ data }: { data: ProjectDashboard }) {
  const hours = new Map(data.timeTrend.map((point) => [point.date, point.hours]));
  const points: { date: string; hours: number }[] = [];
  const cursor = new Date(`${data.time.dateRange.startDate}T00:00:00Z`);
  // The API bounds a custom range to 366 days. The bound also protects malformed cached data.
  for (
    let index = 0;
    index < 366 && cursor.toISOString().slice(0, 10) <= data.time.dateRange.endDate;
    index++
  ) {
    const date = cursor.toISOString().slice(0, 10);
    points.push({ date, hours: Number(hours.get(date) ?? '0') });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return (
    <>
      <div className="po-time-chart" role="img" aria-label="每日实际工时趋势，单位小时">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <AreaChart
            data={points}
            margin={{ top: 12, right: 8, bottom: 0, left: -22 }}
            accessibilityLayer
          >
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
            <XAxis
              dataKey="date"
              tickFormatter={(date: string) => date.slice(5).replace('-', '/')}
              tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
              axisLine={false}
              tickLine={false}
              minTickGap={24}
            />
            <YAxis
              tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              contentStyle={{
                background: 'var(--popover)',
                color: 'var(--popover-foreground)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                fontSize: 12,
              }}
              formatter={(value) => [`${formatHours(String(value))} h`, '实际工时']}
            />
            <Area
              dataKey="hours"
              type="linear"
              stroke="var(--primary)"
              fill="var(--primary)"
              fillOpacity={0.1}
              strokeWidth={2}
              isAnimationActive={false}
              dot={points.length === 1}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <details className="po-trend-details">
        <summary>查看每日工时数据</summary>
        <ScrollArea className="max-h-56" scrollbarVisibility="scroll">
          <dl className="po-daily-values" aria-label="每日工时数据">
            {points.map((point) => (
              <div key={point.date}>
                <dt>{point.date}</dt>
                <dd>{formatHours(String(point.hours))} h</dd>
              </div>
            ))}
          </dl>
        </ScrollArea>
      </details>
    </>
  );
}
