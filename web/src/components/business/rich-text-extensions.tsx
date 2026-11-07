import { useRef, useState } from 'react';
import {
  NodeViewWrapper,
  NodeViewContent,
  ReactNodeViewRenderer,
  type NodeViewProps,
  ReactMarkViewRenderer,
  MarkViewContent,
} from '@tiptap/react';
import type { MarkViewProps } from '@tiptap/core';
import { AlignCenter, AlignLeft } from 'lucide-react';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { Placeholder } from '@tiptap/extension-placeholder';
import { Image } from '@tiptap/extension-image';
import { TableKit } from '@tiptap/extension-table';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { cn } from '@/lib/utils';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { MarkdownPreview } from './markdown-preview';
import { InlineImage, InlineFileLink, inlineAttachmentId } from './attachment-image';
import { imageWidthFromTitle, imageTitleWithWidth } from './markdown-image-size';
export const editorContentClass = cn(
  'min-h-full text-sm leading-6 break-words outline-none',
  '[&_p]:my-1.5 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:text-sm [&_h3]:font-semibold',
  '[&_a]:text-theme-emphasis [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground',
  '[&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-xs',
  '[&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0',
  '[&_ul]:my-2 [&_ul_li]:ml-4 [&_ul_li]:list-disc [&_ol]:my-2 [&_ol_li]:ml-4 [&_ol_li]:list-decimal',
  '[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]_li]:ml-0 [&_ul[data-type=taskList]_li]:flex [&_ul[data-type=taskList]_li]:items-start [&_ul[data-type=taskList]_li]:gap-2 [&_ul[data-type=taskList]_li>label]:mt-1 [&_ul[data-type=taskList]_li>div]:min-w-0 [&_ul[data-type=taskList]_li>div]:flex-1',
  '[&_hr]:my-3 [&_hr]:border-border [&_.tableWrapper]:overflow-x-auto',
  '[&_.selectedCell]:bg-primary/10 [&_td]:relative [&_th]:relative',
  '[&_table]:table-fixed [&_table]:w-full [&_table]:border-collapse [&_table]:text-xs [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-border [&_th]:px-2 [&_th]:py-1 [&_th]:bg-muted',
  '[&_p.is-editor-empty:first-child::before]:pointer-events-none [&_p.is-editor-empty:first-child::before]:float-left [&_p.is-editor-empty:first-child::before]:h-0 [&_p.is-editor-empty:first-child::before]:text-muted-foreground [&_p.is-editor-empty:first-child::before]:content-[attr(data-placeholder)]',
);

function AttachmentImageView({ node, selected, editor, getPos }: NodeViewProps) {
  const src = typeof node.attrs.src === 'string' ? node.attrs.src : undefined;
  const alt = typeof node.attrs.alt === 'string' ? node.attrs.alt : undefined;
  const centered = node.attrs.align === 'center';
  const savedWidth = typeof node.attrs.width === 'number' ? node.attrs.width : undefined;
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const frame = useRef<HTMLSpanElement>(null);
  const drag = useRef<{ x: number; width: number; next: number } | null>(null);
  const width = dragWidth ?? savedWidth;
  function commitImage(attrs: { width?: number; align?: 'left' | 'center' }) {
    const position = getPos();
    if (!editor.isEditable || typeof position !== 'number') return;
    editor
      .chain()
      .setNodeSelection(position)
      .updateAttributes('image', attrs)
      .setNodeSelection(position)
      .run();
  }

  if (!inlineAttachmentId(src)) {
    return <NodeViewWrapper as="span">（仅支持已上传的正文图片）</NodeViewWrapper>;
  }
  return (
    <NodeViewWrapper
      as="span"
      className={
        centered ? 'flex w-full max-w-full justify-center' : 'inline-flex max-w-full align-middle'
      }
      contentEditable={false}
    >
      <span
        ref={frame}
        className={cn('relative inline-flex max-w-full', selected && 'outline-2 outline-primary')}
        style={{ width }}
      >
        <InlineImage src={src} alt={alt} width={width} preview={!editor.isEditable} />
        {selected && editor.isEditable && (
          <>
            <button
              type="button"
              aria-label={centered ? '取消图片居中' : '图片居中'}
              title={centered ? '取消图片居中' : '图片居中'}
              className="absolute top-2 left-2 z-10 inline-flex items-center gap-1 rounded-md bg-background/95 px-2 py-1 text-xs shadow-sm"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => commitImage({ align: centered ? 'left' : 'center' })}
            >
              {centered ? <AlignLeft className="size-4" /> : <AlignCenter className="size-4" />}
              {centered ? '左对齐' : '居中'}
            </button>
            {(['top', 'bottom'] as const).map((corner) => (
              <button
                key={corner}
                type="button"
                aria-label={corner === 'top' ? '从右上角等比调整图片宽度' : '等比调整图片宽度'}
                title="拖动调整宽度；方向键微调"
                className={cn(
                  'absolute right-0 z-10 size-4 touch-none cursor-ew-resize rounded-sm border border-background bg-primary',
                  corner === 'top' ? 'top-0' : 'bottom-0',
                )}
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  const initial = frame.current?.getBoundingClientRect().width ?? 320;
                  drag.current = { x: event.clientX, width: initial, next: initial };
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  const current = drag.current;
                  if (!current) return;
                  current.next = Math.round(
                    Math.max(
                      48,
                      Math.min(
                        4096,
                        current.width + (event.clientX - current.x) * (centered ? 2 : 1),
                      ),
                    ),
                  );
                  setDragWidth(current.next);
                }}
                onPointerUp={(event) => {
                  if (!drag.current) return;
                  commitImage({ width: drag.current.next });
                  drag.current = null;
                  setDragWidth(null);
                  event.currentTarget.releasePointerCapture(event.pointerId);
                }}
                onPointerCancel={() => {
                  drag.current = null;
                  setDragWidth(null);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                  event.preventDefault();
                  event.stopPropagation();
                  const current = frame.current?.getBoundingClientRect().width ?? 320;
                  commitImage({
                    width: Math.round(
                      Math.max(
                        48,
                        Math.min(4096, current + (event.key === 'ArrowRight' ? 16 : -16)),
                      ),
                    ),
                  });
                }}
              />
            ))}
          </>
        )}
      </span>
    </NodeViewWrapper>
  );
}

/** The body only accepts permission-checked attachment references, never external images. */
const AttachmentImage = Image.configure({ inline: true, allowBase64: false }).extend({
  addAttributes() {
    return { ...this.parent?.(), width: { default: null }, align: { default: 'left' } };
  },
  addNodeView() {
    return ReactNodeViewRenderer(AttachmentImageView);
  },
  // Images arrive as inline Markdown tokens; without these hooks the Markdown
  // extension would drop them when loading or saving a document.
  parseMarkdown(token) {
    const src: unknown = token.href;
    if (typeof src !== 'string' || !src) return [];
    return {
      type: 'image',
      attrs: {
        src,
        alt: typeof token.text === 'string' ? token.text : '',
        title: typeof token.title === 'string' ? token.title : null,
        width: imageWidthFromTitle(token.title) ?? null,
      },
    };
  },
  renderMarkdown(node) {
    const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
    if (!src) return '';
    const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : '';
    const title = imageTitleWithWidth(node.attrs?.title, node.attrs?.width);
    const suffix = title ? ` ${JSON.stringify(title)}` : '';
    return `![${alt.replace(/]/g, '\\]')}](${src}${suffix})`;
  },
});

function CodeBlockView({ editor, node }: NodeViewProps) {
  const language = typeof node.attrs.language === 'string' ? node.attrs.language : '';
  const fence = '`'.repeat(
    Math.max(3, ...[...node.textContent.matchAll(/`+/g)].map((match) => match[0].length + 1)),
  );
  const source = `${fence}${language}\n${node.textContent}\n${fence}`;
  if (editor.isEditable) {
    if (language !== 'mermaid')
      return (
        <NodeViewWrapper as="pre">
          <NodeViewContent<'code'> as="code" />
        </NodeViewWrapper>
      );
    return (
      <NodeViewWrapper data-language="mermaid" className="my-2 min-w-0">
        <Tabs defaultValue="source">
          <div
            contentEditable={false}
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <span className="text-xs font-medium text-muted-foreground">Mermaid</span>
            <TabsList aria-label="Mermaid 显示方式">
              <TabsTrigger value="source">源码</TabsTrigger>
              <TabsTrigger value="preview">预览</TabsTrigger>
            </TabsList>
          </div>
          {/* ProseMirror owns this DOM: keep it mounted while previewing. */}
          <TabsContent value="source" keepMounted>
            <pre>
              <NodeViewContent<'code'> as="code" className="language-mermaid" />
            </pre>
          </TabsContent>
          <TabsContent value="preview" contentEditable={false}>
            <MarkdownPreview source={source} />
          </TabsContent>
        </Tabs>
      </NodeViewWrapper>
    );
  }
  return (
    <NodeViewWrapper>
      <div contentEditable={false}>
        <MarkdownPreview source={source} />
      </div>
      {/* Without a target Tiptap appends its source DOM beside the preview. */}
      <NodeViewContent hidden aria-hidden="true" className="hidden" />
    </NodeViewWrapper>
  );
}
function BodyLinkView({ mark, editor }: MarkViewProps) {
  const href = typeof mark.attrs.href === 'string' ? mark.attrs.href : '';
  let name = typeof mark.attrs.title === 'string' ? mark.attrs.title : '';
  if (!inlineAttachmentId(href))
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => {
          if (editor.isEditable) event.preventDefault();
        }}
      >
        <MarkViewContent />
      </a>
    );
  if (!name) {
    // Legacy links have no title attribute; keep their visible filename/type.
    editor.state.doc.descendants((node) => {
      if (name) return false;
      if (node.isText && mark.isInSet(node.marks)) name = node.text ?? '';
    });
  }
  return (
    <InlineFileLink href={href} name={name || '附件'}>
      <MarkViewContent />
    </InlineFileLink>
  );
}
function kitWithViews() {
  return StarterKit.extend({
    addExtensions() {
      return (this.parent?.() ?? []).map((extension) => {
        if (extension.name === 'paragraph')
          return extension.extend({
            parseMarkdown(token, helpers) {
              // StarterKit unwraps image-only paragraphs for block images. Our
              // images are inline, so they must retain their paragraph parent.
              if (token.tokens?.length === 1 && token.tokens[0]?.type === 'image')
                return helpers.createNode(
                  'paragraph',
                  undefined,
                  helpers.parseInline(token.tokens),
                );
              return this.parent?.(token, helpers) ?? [];
            },
          });
        if (extension.name === 'link')
          return extension.extend({
            addMarkView() {
              return ReactMarkViewRenderer(BodyLinkView);
            },
          });
        if (extension.name === 'codeBlock')
          return extension.extend({
            addNodeView() {
              return ReactNodeViewRenderer(CodeBlockView);
            },
          });
        return extension;
      });
    },
  });
}
export function richTextExtensions(placeholder = '') {
  const kit = kitWithViews();
  return [
    kit.configure({
      heading: { levels: [1, 2, 3] },
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        protocols: ['aiflow-attachment'],
      },
    }),
    Placeholder.configure({ placeholder, emptyEditorClass: 'is-editor-empty' }),
    AttachmentImage,
    TableKit,
    TaskList,
    TaskItem.configure({ nested: true }),
    Markdown.configure({ indentation: { style: 'space', size: 2 } }),
  ];
}
