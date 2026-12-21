import { copyText } from '@/lib/copy-text';
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Sparkles } from 'lucide-react';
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
  aiActionLabel,
  aiMenuActions,
  type AiWorkItemReference,
  type AiWorkItemIntent,
  type AiShortcut,
} from '@/lib/ai-work-item-reference';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import './copy-for-ai-button.css';

type CopyProps = {
  reference: AiWorkItemReference;
  canExecute?: boolean;
  continuing?: boolean;
  caseGenerationOnly?: boolean;
  intent?: AiShortcut;
  label?: string;
};

export function CopyForAiButton(props: CopyProps) {
  const { tenantId, projectId, type, id } = props.reference;
  return (
    <CopyAction
      key={[
        tenantId,
        projectId,
        type,
        id,
        props.intent,
        props.canExecute,
        props.continuing,
        props.caseGenerationOnly,
      ].join('/')}
      {...props}
    />
  );
}

function CopyAction({
  reference,
  intent,
  canExecute = false,
  continuing = false,
  caseGenerationOnly = false,
  label = 'AI 助手',
}: CopyProps) {
  const [copied, setCopied] = useState(false);
  const [manualText, setManualText] = useState<string | null>(null);
  const latest = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const actions = aiMenuActions(reference.type, canExecute, continuing, caseGenerationOnly);
  useEffect(
    () => () => {
      latest.current++;
      window.clearTimeout(timer.current);
    },
    [],
  );

  async function copy(action: AiWorkItemIntent) {
    const request = ++latest.current;
    const text = buildAiWorkItemRequest(reference, action);
    window.clearTimeout(timer.current);
    setCopied(false);
    try {
      await copyText(text);
      if (request !== latest.current) return;
      setCopied(true);
      timer.current = window.setTimeout(() => setCopied(false), 3000);
    } catch {
      if (request === latest.current) setManualText(text);
    }
  }

  const button = (
    <Button
      type="button"
      size="sm"
      variant="outline"
      data-ai-copy=""
      className="copy-for-ai-button"
      onClick={intent ? () => void copy(intent) : undefined}
    >
      {copied ? (
        <Check data-icon="inline-start" />
      ) : (
        <Sparkles data-icon="inline-start" className="text-violet-700 dark:text-violet-300" />
      )}
      <span className="bg-linear-to-r from-blue-700 to-violet-700 bg-clip-text text-transparent dark:from-blue-300 dark:to-violet-300 forced-colors:bg-none forced-colors:text-[ButtonText]">
        {copied ? '已复制' : label}
      </span>
      {!intent && <ChevronDown data-icon="inline-end" />}
    </Button>
  );
  return (
    <>
      {intent ? (
        <Tooltip>
          <TooltipTrigger render={button} />
          <TooltipContent>复制 SpecFlow 指令，{aiActionLabel(intent)}</TooltipContent>
        </Tooltip>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger render={button} />
          <DropdownMenuContent data-ai-copy="" align="end" className="w-48">
            <DropdownMenuGroup>
              <DropdownMenuLabel>复制指令到编码助手</DropdownMenuLabel>
              {actions.map((action) => (
                <DropdownMenuItem key={action} onClick={() => void copy(action)}>
                  {aiActionLabel(action)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => void copy('reference')}>
              {aiActionLabel('reference')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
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
