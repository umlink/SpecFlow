import { WorkbenchPageButtons } from './workbench-page-buttons';
import { TruncatedText } from '@/components/common/truncated-text';
import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Link, useLocation } from 'react-router';
import { DataTable } from '@/components/common/data-table';
import { StatusBadge } from '@/components/business/status-badge';
import { severityLabels, statusLabels } from '@/features/defects/defect-definitions';
import { defectSeveritySchema } from '@/features/defects/schemas';
import { Badge } from '@/components/ui/badge';
import { defectDialogPath } from '@/lib/defect-navigation';
import { WorkbenchEmpty } from './workbench-feedback';
import type { WorkbenchDefects as WorkbenchDefectsData } from './schemas';

type Defect = WorkbenchDefectsData['assigned']['items'][number];
type DefectRow = Defect & { attention: string[] };
function severityLabel(value: string) {
  const severity = defectSeveritySchema.safeParse(value);
  return severity.success ? severityLabels[severity.data] : '未分级';
}
const groups = [
  ['assigned', '我负责的'],
  ['reported', '我提交的'],
  ['readyForRetest', '待我回归'],
  ['reopened', '已重开'],
] as const;
export function WorkbenchDefects({
  offset,
  onPage,
  data,
  tenantId,
}: {
  offset: number;
  onPage: (offset: number) => void;
  data?: WorkbenchDefectsData;
  tenantId: string;
}) {
  const records = new Map<string, DefectRow>();
  for (const [key, label] of groups) {
    for (const item of data?.[key].items ?? []) {
      const existing = records.get(item.id);
      if (existing) existing.attention.push(label);
      else records.set(item.id, { ...item, attention: [label] });
    }
  }
  const rows = Array.from(records.values());
  const location = useLocation();
  const source = location.pathname + location.search + location.hash;
  const columns = useMemo<ColumnDef<DefectRow>[]>(
    () => [
      { id: 'code', header: '编码', accessorKey: 'code', size: 150, enableHiding: false },
      {
        id: 'title',
        header: '缺陷',
        size: 300,
        minSize: 180,
        enableHiding: false,
        cell: ({ row }) => (
          <TruncatedText
            text={row.original.title}
            render={
              <Link
                to={defectDialogPath(tenantId, row.original.project.id, row.original.id, source)}
                className="truncate font-medium hover:underline"
              />
            }
          />
        ),
      },
      {
        id: 'project',
        header: '项目',
        size: 180,
        cell: ({ row }) => <TruncatedText text={row.original.project.name} />,
      },
      {
        id: 'status',
        header: '状态',
        size: 120,
        cell: ({ row }) => (
          <StatusBadge status={row.original.status} label={statusLabels[row.original.status]} />
        ),
      },
      {
        id: 'severity',
        header: '严重程度',
        size: 100,
        cell: ({ row }) => (
          <Badge variant="secondary">{severityLabel(row.original.severity)}</Badge>
        ),
      },
      {
        id: 'attention',
        header: '关注类型',
        size: 220,
        cell: ({ row }) => <TruncatedText text={row.original.attention.join('、')} />,
      },
    ],
    [tenantId, source],
  );
  return (
    <section aria-label="我的缺陷" className="min-w-0">
      <DataTable
        label="我的缺陷列表"
        showHeading={false}
        columns={columns}
        data={rows}
        isLoading={!data}
        getRowId={(item) => item.id}
        resetKey={tenantId}
        storageKey="krflow:workbench-defects:columns"
        growColumnId="title"
        bordered
        fitContent
        footer={
          data && (
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {groups.map(([key, label]) => (
                <span key={key}>
                  {label} {data[key].count} 项
                </span>
              ))}
              <WorkbenchPageButtons
                offset={offset}
                total={Math.max(...groups.map(([key]) => data[key].count))}
                onPage={onPage}
              />
            </div>
          )
        }
        emptyState={
          <WorkbenchEmpty
            title="暂无需要关注的缺陷"
            description="分配给你、由你提交或需要你回归的缺陷会显示在这里。"
          />
        }
      />
    </section>
  );
}
