import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/** 操作失败统一弹窗：标题「操作未完成」+ 错误描述；actions 可附加重试/刷新类操作，默认提供「知道了」。 */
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
    <Dialog
      open={error !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>操作未完成</DialogTitle>
          <DialogDescription>{error}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          {actions.map((action) => (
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
          <Button type="button" onClick={onClose}>
            知道了
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
