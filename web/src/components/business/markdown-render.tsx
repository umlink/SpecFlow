import type { RichDocument } from '@/lib/rich-text';
import { createElement } from 'react';
import { isValidElement, lazy, Suspense, type ReactNode } from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeKatex from 'rehype-katex';
import type { PluggableList } from 'unified';
import type { Components } from 'react-markdown';
import 'katex/dist/katex.min.css';
import {
  InlineFileLink,
  InlineImage,
  inlineAttachmentId,
  useAttachmentImageUrl,
} from './attachment-image';
import { MarkdownCodeBlock } from './markdown-code-block';
import { imageWidthFromTitle } from './markdown-image-size';

const RichDocumentPreview = lazy(() => import('./rich-document-preview'));
const MermaidBlock = lazy(() => import('./mermaid-block'));

/**
 * Shared safe Markdown pipeline: GFM + math in, sanitised HTML out. The inline
 * attachment scheme is added to the sanitiser so body images survive; they
 * render through the permission-checked blob loader. External image URLs still
 * never load. KaTeX runs after sanitisation and emits its own trusted markup.
 */
export const sanitizeSchema = {
  ...defaultSchema,
  protocols: {
    ...defaultSchema.protocols,
    src: [...(defaultSchema.protocols?.src ?? ['http', 'https']), 'aiflow-attachment'],
    href: [...(defaultSchema.protocols?.href ?? ['http', 'https', 'mailto']), 'aiflow-attachment'],
  },
  tagNames: [...(defaultSchema.tagNames ?? []), 'math', 'annotation'],
  attributes: {
    ...defaultSchema.attributes,
    math: [...(defaultSchema.attributes?.math ?? []), 'className'],
    annotation: [...(defaultSchema.attributes?.annotation ?? []), 'encoding'],
  },
};

export const markdownRemarkPlugins: PluggableList = [remarkGfm, remarkMath];
export const markdownRehypePlugins: PluggableList = [[rehypeSanitize, sanitizeSchema], rehypeKatex];

export function markdownUrlTransform(url: string): string {
  return url.toLowerCase().startsWith('aiflow-attachment:') ? url : defaultUrlTransform(url);
}

const VIDEO_PATTERN = /\.(mp4|webm|mov|m4v)$/i;

/** Video attachments ride the same image node; the file extension decides. */
function InlineVideo({ attachmentId, alt }: { attachmentId: string; alt?: string }) {
  const { url, loading, failed } = useAttachmentImageUrl(attachmentId);
  if (loading) {
    return (
      <span
        role="status"
        aria-label={`正在加载 ${alt ?? '内嵌视频'}`}
        className="inline-block h-32 w-48 animate-pulse rounded-md bg-muted align-middle"
      />
    );
  }
  if (failed || !url) {
    return (
      <span className="text-xs text-muted-foreground">
        （内嵌视频无法加载{failed ? '或已无权访问' : ''}）
      </span>
    );
  }
  return (
    <video
      src={url}
      controls
      preload="metadata"
      className="max-h-96 max-w-full rounded-lg border border-border"
    >
      {/* Blob content has no caption asset; an empty track satisfies the a11y contract. */}
      <track kind="captions" />
    </video>
  );
}

export function InlineMedia({ src, alt, title }: { src?: string; alt?: string; title?: string }) {
  const attachmentId = inlineAttachmentId(src);
  if (attachmentId && VIDEO_PATTERN.test((alt ?? '').trim())) {
    return <InlineVideo attachmentId={attachmentId} alt={alt} />;
  }
  return <InlineImage src={src} alt={alt} width={imageWidthFromTitle(title)} />;
}

function fencedText(children: ReactNode): string {
  if (typeof children === 'string') return children;
  if (Array.isArray(children)) {
    return children.map((child: ReactNode) => fencedText(child)).join('');
  }
  if (isValidElement<{ children?: ReactNode }>(children))
    return fencedText(children.props.children);
  return '';
}

export const markdownComponents: Components = {
  a: ({ href, children, title }) =>
    inlineAttachmentId(href) ? (
      <InlineFileLink href={href ?? ''} name={fencedText(children)}>
        {children}
      </InlineFileLink>
    ) : (
      <a href={href} title={title}>
        {children}
      </a>
    ),
  img: ({ src, alt, title }) => (
    <InlineMedia
      src={typeof src === 'string' ? src : undefined}
      alt={typeof alt === 'string' ? alt : undefined}
      title={typeof title === 'string' ? title : undefined}
    />
  ),
  code: ({ children, className }) => {
    if (typeof className === 'string' && className.includes('language-mermaid')) {
      return (
        <Suspense
          fallback={
            <div
              role="status"
              aria-label="正在加载图表渲染器"
              className="h-24 animate-pulse rounded-lg bg-muted"
            />
          }
        >
          <MermaidBlock chart={fencedText(children).replace(/\n$/, '')} />
        </Suspense>
      );
    }
    return <code className={className}>{children}</code>;
  },
  pre: ({ children }) => {
    // The mermaid renderer replaces the fenced block; keep <pre> only for code.
    if (
      isValidElement<{ className?: string }>(children) &&
      typeof children.props.className === 'string' &&
      children.props.className.includes('language-mermaid')
    ) {
      return <>{children}</>;
    }
    const text = fencedText(children);
    return (
      <MarkdownCodeBlock key={text} text={text}>
        {children}
      </MarkdownCodeBlock>
    );
  },
};

/** Read-side renderer used by detail pages; the editor preview shares this. */
export function MarkdownPreview({
  source,
  document,
  headingPrefix,
}: {
  source: string;
  document?: RichDocument | null;
  headingPrefix?: string;
}) {
  if (document)
    return (
      <Suspense fallback={<span role="status">正在加载正文…</span>}>
        <RichDocumentPreview document={document} />
      </Suspense>
    );
  const components: Components = headingPrefix
    ? {
        ...markdownComponents,
        ...Object.fromEntries(
          ([1, 2, 3, 4, 5, 6] as const).map((level) => [
            'h' + level,
            ({
              node,
              children,
            }: {
              node?: import('react-markdown').ExtraProps['node'];
              children?: ReactNode;
            }) =>
              createElement(
                'h' + level,
                { id: `${headingPrefix}-line-${node?.position?.start.line ?? 0}` },
                children,
              ),
          ]),
        ),
      }
    : markdownComponents;
  return (
    <div className="text-sm leading-6 break-words [&_a]:text-theme-emphasis [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-xs [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:text-sm [&_h3]:font-semibold [&_li]:ml-4 [&_li]:list-disc [&_ol_li]:list-decimal [&_table]:w-full [&_table]:text-xs [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-border [&_th]:px-2 [&_th]:py-1">
      <ReactMarkdown
        remarkPlugins={markdownRemarkPlugins}
        urlTransform={markdownUrlTransform}
        rehypePlugins={markdownRehypePlugins}
        components={components}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
