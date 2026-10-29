import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';

/**
 * Shared safe Markdown rendering: GFM enabled, raw HTML stripped by
 * rehype-sanitize. Inline attachment images are protected resources behind
 * Bearer auth, so they render as placeholders instead of leaking direct URLs.
 */
export function MarkdownPreview({ source }: { source: string }) {
  return (
    <div className="text-sm leading-6 break-words [&_a]:text-theme-emphasis [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-xs [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:text-sm [&_h3]:font-semibold [&_li]:ml-4 [&_li]:list-disc [&_ol_li]:list-decimal [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_table]:w-full [&_table]:text-xs [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-border [&_th]:px-2 [&_th]:py-1">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={{
          img: () => (
            <span className="text-xs text-muted-foreground">（内嵌图片，见附件面板）</span>
          ),
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
