import {
  AtSign,
  Bell,
  Bug,
  Clock,
  FileText,
  MessageSquare,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { paths } from '@/lib/paths';
import type { NotificationItem, NotificationType } from './schemas';

export const notificationTypeLabels: Record<NotificationType, string> = {
  task_assigned: '任务指派',
  defect_assigned: '缺陷指派',
  status_changed: '状态变更',
  defect_status_changed: '缺陷状态变更',
  comment: '新评论',
  mention: '有人 @ 你',
  due_reminder: '到期提醒',
  weekly_report: '项目周报',
  requirement_content_changed: '需求内容变更',
};
export const notificationTypeIcons: Record<NotificationType, LucideIcon> = {
  task_assigned: UserPlus,
  defect_assigned: Bug,
  status_changed: RefreshCw,
  defect_status_changed: Bug,
  comment: MessageSquare,
  mention: AtSign,
  due_reminder: Clock,
  weekly_report: FileText,
  requirement_content_changed: FileText,
};
export const notificationTypeOptions = Object.keys(notificationTypeLabels) as NotificationType[];
export const notificationIcon = Bell;
/** Comment targets carry the comment id, so they land on the project instead of the parent document. */
export function notificationTargetPath(tenantId: string, item: NotificationItem): string | null {
  if (!item.available || !item.target) return null;
  const { projectId, documentType, documentId } = item.target;
  if (documentType === 'task') return paths.task(tenantId, projectId, documentId);
  if (documentType === 'requirement') return paths.requirement(tenantId, projectId, documentId);
  if (documentType === 'defect') return paths.defect(tenantId, projectId, documentId);
  return paths.project(tenantId, projectId);
}
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
/** Short relative label; older than a week falls back to a local absolute date. */
export function relativeTime(value: string, now: number = Date.now()): string {
  const elapsed = now - new Date(value).getTime();
  if (!Number.isFinite(elapsed) || elapsed < minute) return '刚刚';
  if (elapsed < hour) return `${Math.floor(elapsed / minute)} 分钟前`;
  if (elapsed < day) return `${Math.floor(elapsed / hour)} 小时前`;
  if (elapsed < 7 * day) return `${Math.floor(elapsed / day)} 天前`;
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(value));
}
