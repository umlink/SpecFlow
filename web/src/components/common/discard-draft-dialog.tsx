import { FeedbackDialog } from './error-dialog';

export function DiscardDraftDialog({
  onCancel,
  onDiscard,
}: {
  onCancel: () => void;
  onDiscard: () => void;
}) {
  return (
    <FeedbackDialog
      type="confirm"
      title="放弃未保存的修改？"
      message="关闭后，本次填写的内容将丢失。"
      cancelLabel="继续编辑"
      confirmLabel="放弃并关闭"
      destructive
      onClose={onCancel}
      onConfirm={onDiscard}
    />
  );
}
