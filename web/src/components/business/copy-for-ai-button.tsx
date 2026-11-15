import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import {
  buildAiWorkItemRequest,
  type AiWorkItemReference,
  type RequirementAiIntent,
} from '@/lib/ai-work-item-reference';

export function CopyForAiButton({
  reference,
  successFeedback = 'message',
  intent,
  label = '复制给 AI',
}: {
  reference: AiWorkItemReference;
  successFeedback?: 'message' | 'button';
  intent?: RequirementAiIntent;
  label?: string;
}) {
  const [copied, setCopied] = useState<{ text: string } | null>(null);
  const [manualText, setManualText] = useState<string | null>(null);
  const text = buildAiWorkItemRequest(reference, intent);
  const isCopied = copied?.text === text;
  useEffect(() => {
    if (successFeedback !== 'button' || copied?.text !== text) return;
    const timer = window.setTimeout(() => setCopied(null), 3000);
    return () => window.clearTimeout(timer);
  }, [copied, successFeedback, text]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied({ text });
    } catch {
      setCopied(null);
      setManualText(text);
    }
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => void copy()}>
          {successFeedback === 'button' && isCopied ? (
            <Check data-icon="inline-start" />
          ) : (
            <Copy data-icon="inline-start" />
          )}
          {successFeedback === 'button' && isCopied ? '已复制' : label}
        </Button>
        {successFeedback === 'message' && (
          <span role="status" className="text-xs text-muted-foreground">
            {isCopied ? '已复制，可粘贴到编码助手' : ''}
          </span>
        )}
      </div>
      <Dialog
        open={manualText !== null}
        onOpenChange={(open) => {
          if (!open) setManualText(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>手动复制给 AI</DialogTitle>
            <DialogDescription>剪贴板不可用，请选中下方内容复制到编码助手。</DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="AI 执行指令"
            readOnly
            value={manualText ?? ''}
            className="min-h-64"
            onFocus={(event) => event.currentTarget.select()}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
