import { copyText } from '@/lib/copy-text';
import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Shared by read-side Markdown and the editor's preview. Copy the source, never toolbar text. */
export function MarkdownCodeBlock({ children, text }: { children: ReactNode; text: string }) {
  const [result, setResult] = useState<'idle' | 'copied' | 'failed'>('idle');
  async function copy() {
    try {
      await copyText(text);
      setResult('copied');
    } catch {
      setResult('failed');
    }
  }
  return (
    <div className="my-3 min-w-0 max-w-full overflow-hidden rounded-lg border bg-muted/40">
      <div className="flex items-center justify-end gap-2 border-b px-2 py-1">
        <span role="status" className="text-xs text-muted-foreground">
          {result === 'failed'
            ? '复制失败，请选中下方代码手动复制。'
            : result === 'copied'
              ? '已复制'
              : ''}
        </span>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label="复制代码"
          onClick={() => void copy()}
        >
          {result === 'copied' ? <Check /> : <Copy />}复制
        </Button>
      </div>
      <pre className="m-0! overflow-x-auto p-3 text-xs leading-5 whitespace-pre [&>code]:bg-transparent! [&>code]:p-0!">
        {children}
      </pre>
    </div>
  );
}
