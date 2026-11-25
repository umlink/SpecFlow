import { copyText } from '@/lib/copy-text';
import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';

const COPY_RESTORE_DELAY_MS = 2000;

/** Shows Copy on row hover, flips to a check after copying the code alone, then restores. */
export function CopyCodeButton({ code }: { code: string }) {
  const [result, setResult] = useState<'idle' | 'copied' | 'failed'>('idle');
  const restoreTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(restoreTimer.current), []);
  async function copy() {
    try {
      await copyText(code);
      setResult('copied');
    } catch {
      setResult('failed');
    }
    window.clearTimeout(restoreTimer.current);
    restoreTimer.current = window.setTimeout(() => setResult('idle'), COPY_RESTORE_DELAY_MS);
  }
  const label =
    result === 'copied'
      ? `已复制编码 ${code}`
      : result === 'failed'
        ? '复制失败，请手动复制'
        : `复制编码 ${code}`;
  return (
    <button
      type="button"
      aria-label={label}
      title={result === 'failed' ? '复制失败，请手动复制' : '复制编码'}
      onClick={() => void copy()}
      className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground opacity-0 transition-opacity outline-none hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
    >
      {result === 'copied' ? (
        <Check className="size-3.5" aria-hidden="true" />
      ) : (
        <Copy className="size-3.5" aria-hidden="true" />
      )}
    </button>
  );
}
