import { copyText } from '@/lib/copy-text';
import { useEffect, useRef, useState } from 'react';
import { Check, CircleAlert, Copy } from 'lucide-react';

const COPY_RESTORE_DELAY_MS = 2000;

export function CopyCellButton({ text }: { text: string }) {
  const [result, setResult] = useState<'idle' | 'copied' | 'failed'>('idle');
  const restoreTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(restoreTimer.current), []);
  async function copy() {
    try {
      await copyText(text);
      setResult('copied');
    } catch {
      setResult('failed');
    }
    window.clearTimeout(restoreTimer.current);
    restoreTimer.current = window.setTimeout(() => setResult('idle'), COPY_RESTORE_DELAY_MS);
  }
  const label =
    result === 'copied'
      ? `已复制 ${text}`
      : result === 'failed'
        ? '复制失败，请手动复制'
        : `复制 ${text}`;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-result={result}
      onClick={(event) => {
        event.stopPropagation();
        void copy();
      }}
      className="pointer-events-none absolute end-0 top-1/2 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-sm bg-card text-muted-foreground opacity-0 outline-none motion-safe:transition-opacity group-hover:bg-muted group-focus-within:bg-muted group-hover/table-cell:pointer-events-auto group-hover/table-cell:opacity-100 data-[result=copied]:opacity-100 data-[result=failed]:opacity-100 hover:text-foreground focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100"
    >
      {result === 'copied' ? (
        <Check className="size-3.5" aria-hidden="true" />
      ) : result === 'failed' ? (
        <CircleAlert className="size-3.5" aria-hidden="true" />
      ) : (
        <Copy className="size-3.5" aria-hidden="true" />
      )}
    </button>
  );
}
