import { ScrollArea } from '@/components/ui/scroll-area';
import { useEffect, useRef, useState } from 'react';
import { Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, isAbortError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { previewAiTemplate } from './api';
import { aiFeatureLabels } from './schemas';
import type { AiFeature } from './schemas';

export function AiTemplatePreview({
  tenantId,
  feature,
  prompt,
  constraints,
  disabled,
}: {
  tenantId: string;
  feature: AiFeature;
  prompt: string;
  constraints: string;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ source: string; text: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );
  async function preview() {
    if (disabled || active.current || !prompt.trim() || prompt.length > 20000) return;
    const controller = new AbortController();
    active.current = controller;
    const source = prompt;
    setOpen(true);
    setPending(true);
    setResult(null);
    setMessage(null);
    try {
      const response = await previewAiTemplate(tenantId, feature, source, controller.signal);
      if (!controller.signal.aborted) setResult({ source, text: response.preview });
    } catch (error) {
      if (!controller.signal.aborted && !isAbortError(error))
        setMessage(
          error instanceof ApiError && error.code === serverErrorCodes.UNKNOWN_TEMPLATE_VARIABLE
            ? '提示词包含未知变量，请按编辑区的可用变量列表修改后重新预览。'
            : error instanceof ApiError
              ? error.message
              : '虚拟预览未完成，请检查网络后重试。',
        );
    } finally {
      if (active.current === controller) {
        active.current = null;
        setPending(false);
      }
    }
  }
  function close() {
    active.current?.abort();
    active.current = null;
    setPending(false);
    setOpen(false);
    setResult(null);
    setMessage(null);
  }
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        disabled={disabled || pending || !prompt.trim() || prompt.length > 20000}
        onClick={() => void preview()}
      >
        <Eye data-icon="inline-start" />
        虚拟预览
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) close();
        }}
      >
        <DialogContent scrollable={false} className="flex max-h-[85dvh] flex-col sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{aiFeatureLabels[feature]} · 提示词虚拟预览</DialogTitle>
            <DialogDescription>
              使用当前编辑内容和固定虚拟数据展开；不会保存配置、调用模型或计入用量。此处不是模型回答，也不代表完整生产请求。
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="min-h-0 flex-1" contentClassName="flex flex-col gap-4">
            <section aria-label="只读系统边界" className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">只读系统边界</h3>
              <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">
                {constraints}
              </p>
            </section>
            {pending && (
              <p role="status" className="flex items-center gap-2 text-sm">
                <Spinner />
                正在展开虚拟数据…
              </p>
            )}
            {message && (
              <Alert variant="destructive">
                <AlertTitle>虚拟预览失败</AlertTitle>
                <AlertDescription>{message}</AlertDescription>
              </Alert>
            )}
            {result && (
              <section aria-label="虚拟展开结果" className="flex flex-col gap-2">
                <h3 className="text-sm font-medium">业务提示词展开结果</h3>
                {result.source !== prompt && (
                  <Alert>
                    <AlertTitle>编辑内容已变化</AlertTitle>
                    <AlertDescription>下方保留上次预览，请重新预览当前编辑内容。</AlertDescription>
                  </Alert>
                )}
                <pre className="whitespace-pre-wrap break-words rounded-lg bg-muted p-4 font-mono text-xs leading-6">
                  {result.text}
                </pre>
              </section>
            )}
          </ScrollArea>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={pending || disabled || !prompt.trim() || prompt.length > 20000}
              onClick={() => void preview()}
            >
              重新预览
            </Button>
            <Button type="button" onClick={close}>
              {pending ? '取消预览' : '关闭预览'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
