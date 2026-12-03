import { useId, useState } from 'react';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';

/** Reviewing a newer version never saves or replaces the caller's draft. */
export function ConflictReview({
  draft,
  load,
  onReviewed,
}: {
  draft: string;
  /** A null result leaves feedback to the caller that owns the failed read. */
  load: () => Promise<{ version: number; content: string } | null>;
  onReviewed: (version: number) => void;
}) {
  const id = useId();
  const [latest, setLatest] = useState<{ version: number; content: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  async function review() {
    if (loading) return;
    setLoading(true);
    setFailed(false);
    try {
      setLatest(await load());
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={loading}
        onClick={() => void review()}
      >
        {loading ? '正在加载…' : '查看最新内容'}
      </Button>
      <FeedbackDialog message={failed ? '最新内容加载失败，当前输入已保留，请重试。' : null} />
      <Dialog
        open={latest !== null}
        onOpenChange={(open) => {
          if (!open) setLatest(null);
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>核对最新内容</DialogTitle>
            <DialogDescription>
              请对照最新版本调整自己的输入。确认只更新本次编辑依据，不会自动保存或合并；仍需回到表单手动保存。
            </DialogDescription>
          </DialogHeader>
          <FieldGroup className="grid min-w-0 gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${id}-draft`}>本次输入</FieldLabel>
              <Textarea id={`${id}-draft`} aria-label="本次输入" readOnly rows={12} value={draft} />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-latest`}>服务器最新内容</FieldLabel>
              <Textarea
                id={`${id}-latest`}
                aria-label="服务器最新内容"
                readOnly
                rows={12}
                value={latest?.content ?? ''}
              />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLatest(null)}>
              返回继续核对
            </Button>
            <Button
              onClick={() => {
                if (latest) {
                  onReviewed(latest.version);
                  setLatest(null);
                }
              }}
            >
              已核对，保留我的编辑
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
