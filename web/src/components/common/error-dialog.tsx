import { useState, type ReactNode } from 'react';
import { CircleCheck, CircleHelp, CircleX, Info, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export type FeedbackType = 'info' | 'success' | 'warning' | 'error' | 'confirm';
const feedbackAppearance = {
  info: { title: '提示', icon: Info, className: 'text-primary' },
  success: { title: '操作成功', icon: CircleCheck, className: 'text-status-done' },
  warning: { title: '请注意', icon: TriangleAlert, className: 'text-status-blocked' },
  error: { title: '操作未完成', icon: CircleX, className: 'text-destructive' },
  confirm: { title: '请确认操作', icon: CircleHelp, className: 'text-primary' },
} satisfies Record<FeedbackType, { title: string; icon: typeof Info; className: string }>;

type FeedbackDialogProps = {
  message: ReactNode;
  title?: string;
  type?: FeedbackType;
  onClose?: () => void;
  actions?: ReactNode;
  /** Stable response/error identity when message contains JSX. */
  eventKey?: unknown;
  onConfirm?: () => void;
  confirmLabel?: string;
  cancelLabel?: string;
  pending?: boolean;
  destructive?: boolean;
};

/** Dismisses one feedback event, without resetting its request, draft or recovery state. */
export function FeedbackDialog({
  message,
  title,
  type = 'error',
  onClose,
  actions,
  eventKey,
  onConfirm,
  confirmLabel = '确认',
  cancelLabel = '取消',
  pending = false,
  destructive = false,
}: FeedbackDialogProps) {
  const key = eventKey ?? message;
  const [dismissal, setDismissal] = useState({ key, dismissed: false });
  // A new request result can reopen the dialog; ordinary rerenders cannot.
  if (!Object.is(dismissal.key, key)) setDismissal({ key, dismissed: false });
  const present = message !== null && message !== undefined && message !== '' && message !== false;
  const appearance = feedbackAppearance[type];
  const Icon = appearance.icon;
  function close() {
    if (pending) return;
    setDismissal({ key, dismissed: true });
    onClose?.();
  }
  return (
    <AlertDialog
      open={present && (!Object.is(dismissal.key, key) || !dismissal.dismissed)}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <AlertDialogContent data-feedback-type={type}>
        <div className="flex items-center gap-2">
          <Icon aria-hidden="true" className={`size-5 shrink-0 ${appearance.className}`} />
          <AlertDialogTitle className="font-heading text-[18px] font-semibold">
            {title ?? appearance.title}
          </AlertDialogTitle>
        </div>
        <AlertDialogDescription
          render={<div />}
          className="space-y-2 break-words text-sm text-muted-foreground"
        >
          {message}
        </AlertDialogDescription>
        <div className="-mx-4 -mb-4 flex flex-wrap justify-end gap-2 border-t p-4">
          {type === 'confirm' && (
            <Button type="button" variant="secondary" disabled={pending} onClick={close}>
              {cancelLabel}
            </Button>
          )}
          {actions}
          {type === 'confirm' ? (
            <Button
              type="button"
              variant={destructive ? 'destructive' : 'default'}
              disabled={pending || !onConfirm}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          ) : (
            <Button type="button" disabled={pending} onClick={close}>
              知道了
            </Button>
          )}
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Compatibility entry point for existing error-only callers. */
export function ErrorDialog({
  error,
  onClose,
  actions = [],
}: {
  error: string | null;
  onClose: () => void;
  actions?: { label: string; onClick: () => void; pending?: boolean }[];
}) {
  return (
    <FeedbackDialog
      message={error}
      type="error"
      onClose={onClose}
      actions={actions.map((action) => (
        <Button
          key={action.label}
          type="button"
          variant="secondary"
          disabled={action.pending}
          onClick={action.onClick}
        >
          {action.label}
        </Button>
      ))}
    />
  );
}
