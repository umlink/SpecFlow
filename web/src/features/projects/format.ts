export const taskStatusLabels: Record<string, string> = {
  todo: '待办',
  in_progress: '进行中',
  blocked: '阻塞',
  done: '已完成',
  cancelled: '已取消',
};
export const requirementStatusLabels: Record<string, string> = {
  draft: '草案',
  confirmed: '已确认',
  in_progress: '实现中',
  done: '已完成',
  cancelled: '已取消',
};
export const priorityLabels: Record<string, string> = {
  P0: 'P0',
  P1: 'P1',
  P2: 'P2',
  P3: 'P3',
};
export const riskTypeLabels: Record<string, string> = {
  overdue: '逾期任务',
  blocked: '阻塞任务',
  overload: '成员过载',
  requirement_without_tasks: '需求无任务',
  project_due: '项目临近截止',
  overtime: '工时超支',
};
export const riskSubjectLabels: Record<string, string> = {
  task: '任务',
  requirement: '需求',
  user: '成员',
  project: '项目',
};
export const projectStatusLabels: Record<string, string> = {
  active: '进行中',
  archived: '已归档',
};
export const memberRoleLabels: Record<string, string> = {
  leader: '负责人',
  member: '成员',
};
export function joinedLabel(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value));
}
export function formatHours(value: string): string {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return '0';
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(parsed);
}
export function formatPercent(rate: string): string {
  const parsed = Number(rate);
  return Number.isFinite(parsed) ? `${Math.round(parsed * 100)}%` : '0%';
}
export function dateLabel(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value + 'T12:00:00Z'));
}
export function updateLabel(value: string, timezone: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timezone,
  }).format(new Date(value));
}
export function rangeLabel(startDate: string, endDate: string): string {
  return `${dateLabel(startDate)} – ${dateLabel(endDate)}`;
}
export function projectDates(startDate: string | null, endDate: string | null): string {
  if (!startDate && !endDate) return '未设置起止日期';
  if (startDate && endDate) return `${dateLabel(startDate)} – ${dateLabel(endDate)}`;
  return startDate ? `${dateLabel(startDate)} 起` : `截止 ${dateLabel(endDate as string)}`;
}
