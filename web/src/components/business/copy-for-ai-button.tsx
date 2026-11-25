import { copyText } from '@/lib/copy-text';
import { useEffect, useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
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
  getAiWorkItemHint,
  type AiWorkItemReference,
  type AiWorkItemIntent,
} from '@/lib/ai-work-item-reference';
import './copy-for-ai-button.css';

export function CopyForAiButton({
  reference,
  successFeedback = 'message',
  intent,
  label = '复制给 AI',
  showInstructionTooltip = true,
}: {
  reference: AiWorkItemReference;
  successFeedback?: 'message' | 'button';
  intent?: AiWorkItemIntent;
  label?: string;
  showInstructionTooltip?: boolean;
}) {
  const [copied, setCopied] = useState<{ text: string } | null>(null);
  const [manualText, setManualText] = useState<string | null>(null);
  const text = buildAiWorkItemRequest(reference, intent);
  const isCopied = copied?.text === text;
  const showCopiedInButton = successFeedback === 'button' && isCopied;
  useEffect(() => {
    if (successFeedback !== 'button' || copied?.text !== text) return;
    const timer = window.setTimeout(() => setCopied(null), 3000);
    return () => window.clearTimeout(timer);
  }, [copied, successFeedback, text]);
  async function copy() {
    try {
      await copyText(text);
      setCopied({ text });
    } catch {
      setCopied(null);
      setManualText(text);
    }
  }
  const button = (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="copy-for-ai-button"
      onClick={() => void copy()}
    >
      {showCopiedInButton ? (
        <Check data-icon="inline-start" />
      ) : (
        <Sparkles data-icon="inline-start" className="text-violet-700 dark:text-violet-300" />
      )}
      {showCopiedInButton ? (
        '已复制'
      ) : (
        <span className="bg-linear-to-r from-blue-700 to-violet-700 bg-clip-text text-transparent dark:from-blue-300 dark:to-violet-300 forced-colors:bg-none forced-colors:text-[ButtonText]">
          {label}
        </span>
      )}
    </Button>
  );
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {showInstructionTooltip ? (
          <Tooltip>
            <TooltipTrigger render={button} />
            <TooltipContent className="max-w-sm text-left leading-relaxed">
              {getAiWorkItemHint(reference, intent)}
            </TooltipContent>
          </Tooltip>
        ) : (
          button
        )}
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
