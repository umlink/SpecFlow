import { FeedbackDialog } from '@/components/common/error-dialog';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api/client';
import { getSessionSnapshot } from '@/lib/auth/session';
import { setNotificationPreferences } from './api';
import { notificationPreferencesQuery } from './queries';
import type { NotificationPreferences } from './schemas';

const fields: { key: keyof NotificationPreferences; title: string; description: string }[] = [
  { key: 'task_assigned', title: '任务指派', description: '任务分配给你时通知。' },
  { key: 'defect_assigned', title: '缺陷指派', description: '缺陷分配给你时通知。' },
  { key: 'status_changed', title: '状态变更', description: '你负责的任务状态发生变化时通知。' },
  {
    key: 'defect_status_changed',
    title: '缺陷状态变更',
    description: '你提交或负责的缺陷状态发生变化时通知。',
  },
  { key: 'comment', title: '新评论', description: '你参与的需求或任务有新评论时通知。' },
  { key: 'mention', title: '提及', description: '有人在评论中 @ 你时通知。' },
  {
    key: 'due_reminder',
    title: '到期提醒',
    description: '任务截止前 24 小时内提醒一次，按组织时区计算。',
  },
  {
    key: 'requirement_content_changed',
    title: '需求内容变更',
    description: '相关需求正文或资料发生变更时通知。',
  },
];
function PreferencesForm({
  tenantId,
  initial,
  onClose,
}: {
  tenantId: string;
  initial: NotificationPreferences;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<NotificationPreferences>(initial);
  const [message, setMessage] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (values: NotificationPreferences) => setNotificationPreferences(tenantId, values),
    onMutate: () => getSessionSnapshot().scopeVersion,
    onSuccess: (saved, _variables, scopeVersion) => {
      if (getSessionSnapshot().scopeVersion !== scopeVersion) return;
      queryClient.setQueryData(notificationPreferencesQuery(tenantId).queryKey, saved);
      onClose();
    },
    onError: (error: unknown) => {
      setMessage(error instanceof ApiError ? error.message : '偏好保存失败，请稍后重试。');
    },
  });
  const dirty = fields.some((field) => draft[field.key] !== initial[field.key]);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (save.isPending) return;
        setMessage(null);
        save.mutate(draft);
      }}
    >
      <p className="text-xs text-muted-foreground">
        仅站内通知，作用于你在当前组织的账号，不影响其他成员。
      </p>
      <div className="flex flex-col divide-y rounded-xl ring-1 ring-border">
        {fields.map((field) => (
          <label
            key={field.key}
            className="flex cursor-pointer items-start justify-between gap-4 px-4 py-3"
          >
            <span className="flex flex-col gap-0.5">
              <span className="text-sm font-medium">{field.title}</span>
              <span className="text-xs text-muted-foreground">{field.description}</span>
            </span>
            <input
              type="checkbox"
              checked={draft[field.key]}
              onChange={(event) =>
                setDraft((previous) => ({ ...previous, [field.key]: event.target.checked }))
              }
              className="mt-1 size-4 shrink-0 accent-[var(--primary)]"
              aria-label={field.title}
            />
          </label>
        ))}
      </div>
      {message && (
        <FeedbackDialog eventKey={message} message={message} onClose={() => setMessage(null)} />
      )}
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose} disabled={save.isPending}>
          取消
        </Button>
        <Button type="submit" disabled={save.isPending || !dirty}>
          {save.isPending && <Spinner />}
          保存偏好
        </Button>
      </DialogFooter>
    </form>
  );
}
export function NotificationPreferencesDialog({
  tenantId,
  open,
  onOpenChange,
}: {
  tenantId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const query = useQuery({ ...notificationPreferencesQuery(tenantId), enabled: open });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>通知偏好</DialogTitle>
          <DialogDescription>
            关闭某类通知后不再产生站内提醒；已产生的历史通知保留。
          </DialogDescription>
        </DialogHeader>
        {query.isPending ? (
          <p role="status" className="py-6 text-center text-sm text-muted-foreground">
            正在加载偏好…
          </p>
        ) : query.isError ? (
          <>
            <FeedbackDialog
              eventKey={query.error}
              message={
                <>{query.error instanceof ApiError ? query.error.message : '偏好加载失败。'}</>
              }
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void query.refetch()}
              >
                重新加载
              </Button>
            </div>
          </>
        ) : (
          <PreferencesForm
            key={tenantId}
            tenantId={tenantId}
            initial={query.data}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
