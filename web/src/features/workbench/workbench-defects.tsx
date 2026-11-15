import { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowUpRight } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { DataTable } from '@/components/common/data-table';
import { StatusBadge } from '@/components/business/status-badge';
import { Badge } from '@/components/ui/badge';
import { defectDialogPath } from '@/lib/defect-navigation';
import { paths } from '@/lib/paths';
import { WorkbenchEmpty } from './workbench-feedback';
import type { WorkbenchDefects as WorkbenchDefectsData } from './schemas';

type Defect = WorkbenchDefectsData['assigned']['items'][number];
type DefectRow = Defect & { attention: string[] };
const defectStatusLabels: Record<Defect['status'], string> = {
  reported: '待处理',
  in_progress: '处理中',
  waiting_design: '待需求设计',
  ready_for_retest: '已修复',
  closed: '已关闭',
  reopened: '已重开',
};
const groups = [
  ['assigned', '我负责的'],
  ['reported', '我提交的'],
  ['readyForRetest', '待我回归'],
  ['reopened', '已重开'],
] as const;
export function WorkbenchDefects({
  data,
  tenantId,
}: {
  data: WorkbenchDefectsData;
  tenantId: string;
}) {
  const records = new Map<string, DefectRow>();
  for (const [key, label] of groups) {
    for (const item of data[key].items) {
      const existing = records.get(item.id);
      if (existing) existing.attention.push(label);
      else records.set(item.id, { ...item, attention: [label] });
    }
  }
  const rows = Array.from(records.values());
  const projectId = rows.at(0)?.project.id;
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
          <Link
            to={defectDialogPath(tenantId, row.original.project.id, row.original.id, source)}
            className="truncate font-medium hover:underline"
            title={row.original.title}
          >
            {row.original.title}
          </Link>
        ),
      },
      {
        id: 'project',
        header: '项目',
        size: 180,
        cell: ({ row }) => (
          <span className="truncate" title={row.original.project.name}>
            {row.original.project.name}
          </span>
        ),
      },
      {
        id: 'status',
        header: '状态',
        size: 120,
        cell: ({ row }) => (
          <StatusBadge
            status={row.original.status}
            label={defectStatusLabels[row.original.status]}
          />
        ),
      },
      {
        id: 'severity',
        header: '严重程度',
        size: 100,
        cell: ({ row }) => <Badge variant="secondary">{row.original.severity}</Badge>,
      },
      {
        id: 'attention',
        header: '关注类型',
        size: 220,
        cell: ({ row }) => (
          <span className="truncate" title={row.original.attention.join('、')}>
            {row.original.attention.join('、')}
          </span>
        ),
      },
    ],
    [tenantId, source],
  );
  return (
    <section aria-label="我的缺陷" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">我的缺陷</h2>
        {projectId && (
          <Link
            to={paths.defects(tenantId, projectId)}
            className="text-sm text-primary hover:underline"
          >
            打开缺陷列表 <ArrowUpRight className="inline size-4" />
          </Link>
        )}
      </div>
      <DataTable
        label="我的缺陷列表"
        showHeading={false}
        columns={columns}
        data={rows}
        getRowId={(item) => item.id}
        resetKey={tenantId}
        storageKey="krflow:workbench-defects:columns"
        growColumnId="title"
        bordered
        fitContent
        footer={
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {groups.map(([key, label]) => (
              <span key={key}>
                {label} {data[key].count} 项
              </span>
            ))}
          </div>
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
