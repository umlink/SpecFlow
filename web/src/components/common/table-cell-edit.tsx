import { FeedbackDialog } from './error-dialog';
import { ChevronDown } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from '@/components/common/option-dropdown';
import { ApiError } from '@/lib/api/client';

/** Small cell editor; the feature owns validation, authorization, writes and cache updates. */
export function TableCellEdit({
  label,
  value,
  display,
  triggerContent,
  options,
  disabled,
  onSave,
  onRefresh,
  maxLength,
  variant = 'default',
}: {
  variant?: 'default' | 'compact';
  label: string;
  value: string;
  display?: string;
  triggerContent?: ReactNode;
  options?: Array<{ value: string; label: ReactNode }>;
  maxLength?: number;
  disabled: boolean;
  onSave: (value: string) => Promise<unknown>;
  onRefresh: () => Promise<unknown>;
}) {
  const fieldId = useId();
  const [open, setOpen] = useState(false),
    [draft, setDraft] = useState(value);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  async function save() {
    if (busy || disabled || failed) return;
    setBusy(true);
    try {
      await onSave(draft);
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : '保存未完成，请先刷新确认最新结果。');
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) setOpen(next);
      }}
    >
      <Button
        variant={variant === 'compact' ? 'secondary' : 'ghost'}
        size="sm"
        className={
          variant === 'compact'
            ? 'h-7 max-w-full justify-start gap-2 border-0 text-[13px] shadow-none'
            : 'max-w-full justify-start truncate'
        }
        disabled={disabled}
        aria-label={label}
        onClick={() => {
          if (!failed) {
            setDraft(value);
            setError(null);
          }
          setOpen(true);
        }}
      >
        <span className="min-w-0 truncate">{triggerContent ?? display ?? value}</span>
        {variant === 'compact' && (
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        )}
      </Button>
      <DialogContent className={variant === 'compact' ? 'sm:max-w-lg' : undefined}>
        <DialogHeader>
          <DialogTitle className={variant === 'compact' ? 'text-lg' : undefined}>
            {label}
          </DialogTitle>
          <DialogDescription>
            仅更新当前字段；保存时检查版本，失败后先刷新确认最新结果。
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
            {options ? (
              <Select
                value={draft}
                onValueChange={(v) => v !== null && setDraft(v)}
                disabled={busy || failed}
              >
                <SelectTrigger id={fieldId} aria-label={label}>
                  <SelectValue>
                    {options.find((o) => o.value === draft)?.label ?? display}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {options.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            ) : (
              <Input
                className={
                  variant === 'compact' ? 'border-transparent bg-secondary shadow-none' : undefined
                }
                maxLength={maxLength}
                id={fieldId}
                aria-label={label}
                value={draft}
                disabled={busy || failed}
                onChange={(e) => setDraft(e.target.value)}
              />
            )}
          </Field>
          <FeedbackDialog message={error} />
        </FieldGroup>
        <DialogFooter className={variant === 'compact' ? 'border-t pt-4' : undefined}>
          <Button
            variant={variant === 'compact' ? 'secondary' : 'outline'}
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            取消
          </Button>
          {failed ? (
            <Button
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void onRefresh()
                  .then(() => {
                    setOpen(false);
                    setFailed(false);
                    setError(null);
                  })
                  .catch(() => setError('刷新失败，请重试。'))
                  .finally(() => setBusy(false));
              }}
            >
              刷新后重新编辑
            </Button>
          ) : (
            <Button
              disabled={disabled || draft === value || !draft.trim()}
              busy={busy}
              busyLabel="保存中…"
              onClick={() => void save()}
            >
              保存
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
