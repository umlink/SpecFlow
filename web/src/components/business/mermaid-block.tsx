import { useEffect, useState } from 'react';

let mermaidPromise: Promise<(typeof import('mermaid'))['default']> | null = null;
let renderSeq = 0;

function loadMermaid() {
  mermaidPromise ??= import('mermaid').then((mod) => {
    mod.default.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'redux-color',
      look: 'neo',
      fontFamily: '"Geist Variable", "PingFang SC", "Microsoft YaHei", sans-serif',
      themeVariables: { fontSize: '14px' },
    });
    return mod.default;
  });
  return mermaidPromise;
}

/**
 * Lazily loaded Mermaid renderer; only mounted when a ```mermaid fence exists
 * so the ~1MB diagram runtime never enters the main bundle. Errors fall back
 * to the raw fence text instead of hiding authoring mistakes.
 */
export default function MermaidBlock({ chart }: { chart: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadMermaid()
      .then(async (mermaid) => {
        const id = `aiflow-mermaid-${(renderSeq += 1)}`;
        const { svg: rendered } = await mermaid.render(id, chart);
        if (!cancelled) {
          setSvg(rendered);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
          setSvg(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [chart]);

  if (failed) {
    return (
      <div
        role="img"
        aria-label="Mermaid 图表语法错误"
        className="rounded-lg border border-destructive/40 bg-destructive/5 p-3"
      >
        <p className="mb-1 text-xs text-destructive">Mermaid 语法错误，已显示原始内容：</p>
        <pre className="overflow-x-auto text-xs">{chart}</pre>
      </div>
    );
  }
  if (svg === null) {
    return (
      <div
        role="status"
        aria-label="正在渲染 Mermaid 图表"
        className="h-24 animate-pulse rounded-lg bg-muted"
      />
    );
  }
  return (
    <div
      className="flex justify-center overflow-x-auto rounded-md bg-muted/20 p-4 [&_svg]:h-auto [&_svg]:max-w-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
