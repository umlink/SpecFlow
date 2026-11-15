import { ATTACHMENT_ACCEPT } from '@/lib/attachment-file-types';
import { richTextExtensions, editorContentClass } from './rich-text-extensions';
import { richDocumentSchema, type RichDocument } from '@/lib/rich-text';
import type { EditorEvents } from '@tiptap/core';
import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import {
  Bold,
  Code,
  Workflow,
  Heading2,
  Italic,
  Link2,
  List,
  ListOrdered,
  ListTodo,
  Minus,
  Paperclip,
  ImagePlus,
  Maximize2,
  Minimize2,
  Quote,
  Redo2,
  Strikethrough,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { inlineAttachmentId } from './attachment-image';
import { MarkdownPreview } from './markdown-preview';
import { MarkdownTableMenu } from './markdown-table-menu';
import { MarkdownTableBubbleMenu } from './markdown-table-bubble-menu';
import { mermaidTemplates } from './mermaid-templates';

export type UploadedReference = { id: string; originalName: string; mimeType: string };

/** Split around the selection rather than converting the surrounding paragraph. */
export function insertSelectedCodeBlock(editor: Editor): boolean {
  if (editor.isActive('codeBlock')) return editor.chain().focus().toggleCodeBlock().run();
  const { from, to } = editor.state.selection;
  const text = editor.state.doc.textBetween(from, to, '\n');
  return editor
    .chain()
    .focus()
    .insertContentAt(
      { from, to },
      {
        type: 'codeBlock',
        content: text ? [{ type: 'text', text }] : [],
      },
    )
    .run();
}

/** Insert a chosen template; never overwrite another code block's source. */
export function insertMermaidCodeBlock(editor: Editor, source: string): boolean {
  const { from, to, $from } = editor.state.selection;
  const range = $from.parent.type.name === 'codeBlock' ? $from.after() : { from, to };
  return editor
    .chain()
    .focus()
    .insertContentAt(range, {
      type: 'codeBlock',
      attrs: { language: 'mermaid' },
      content: [{ type: 'text', text: source }],
    })
    .run();
}

export function insertUploadedReference(
  editor: Editor,
  uploaded: UploadedReference,
  range: { from: number; to: number },
  asImage: boolean,
): boolean {
  const src = `aiflow-attachment:${uploaded.id}`;
  const node = asImage
    ? { type: 'image', attrs: { src, alt: uploaded.originalName } }
    : {
        type: 'text',
        text: uploaded.originalName,
        marks: [{ type: 'link', attrs: { href: src, title: uploaded.originalName } }],
      };
  const position = editor.state.doc.resolve(range.from);
  const link = editor.schema.marks.link;
  const image = editor.schema.nodes.image;
  const inlineAllowed =
    position.parent.inlineContent &&
    (asImage
      ? Boolean(image && position.parent.canReplaceWith(position.index(), position.index(), image))
      : Boolean(link && position.parent.type.allowsMarkType(link)));
  if (!inlineAllowed) {
    const paragraph = editor.schema.nodes.paragraph;
    if (!paragraph) return false;
    // Code blocks cannot contain links/images, and table boundaries cannot contain text.
    // Find the nearest parent that can accept a regular paragraph after this block.
    let after = editor.state.doc.content.size;
    for (let depth = position.depth; depth > 0; depth--) {
      const parent = position.node(depth - 1);
      const index = position.indexAfter(depth - 1);
      if (parent.canReplaceWith(index, index, paragraph)) {
        after = position.after(depth);
        break;
      }
    }
    return editor
      .chain()
      .focus()
      .insertContentAt(after, { type: 'paragraph', content: [node] })
      .run();
  }
  return editor.chain().focus().insertContentAt(range, node).run();
}

function ToolButton({
  label,
  active = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant={active ? 'secondary' : 'ghost'}
      size="icon-sm"
      aria-label={label}
      title={label}
      onMouseDown={(event) => event.preventDefault()}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function ToolbarDivider() {
  return <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-border" />;
}

export function MarkdownEditor({
  value,
  document,
  onChange,
  ariaLabel,
  placeholder,
  disabled,
  uploadFile,
  height = 260,
  maxHeight,
  fill = false,
  showToolbar = true,
  preview: previewProp = 'edit',
}: {
  value: string;
  document?: RichDocument | null;
  onChange: (next: string, document: RichDocument) => void;
  ariaLabel: string;
  placeholder?: string;
  disabled?: boolean;
  /** Uploads a body resource; independent attachments use their own panel. */
  uploadFile?: (file: File) => Promise<UploadedReference>;
  height?: number;
  /** Grow with content from height up to this limit; ignored in fill/fullscreen mode. */
  maxHeight?: number;
  fill?: boolean;
  /** Whether to display the top formatting toolbar. */
  showToolbar?: boolean;
  preview?: 'edit' | 'live';
}) {
  const [fullScreen, setFullScreen] = useState(false);
  const [editorScrollContainer, setEditorScrollContainer] = useState<HTMLDivElement | null>(null);
  const previousFullScreen = useRef(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadErrorPhase, setUploadErrorPhase] = useState<'upload' | 'insert'>('upload');
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const onChangeRef = useRef(onChange);
  const uploadFileRef = useRef(uploadFile);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadLock = useRef(false);
  const uploadGeneration = useRef(0);
  useEffect(
    () => () => {
      uploadGeneration.current++;
    },
    [],
  );

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  useEffect(() => {
    uploadFileRef.current = uploadFile;
  }, [uploadFile]);

  async function uploadFiles(
    files: File[],
    dropPosition?: number,
    mode: 'auto' | 'image' | 'file' = 'auto',
  ) {
    const upload = uploadFileRef.current;
    const current = editorRef.current;
    if (!files.length || !upload || !current?.isEditable || uploadLock.current) return;
    uploadLock.current = true;
    const generation = uploadGeneration.current;
    let bookmark = current.state.selection.getBookmark();
    let drop = dropPosition;
    const track = ({ transaction }: EditorEvents['transaction']) => {
      bookmark = bookmark.map(transaction.mapping);
      if (drop !== undefined) drop = transaction.mapping.map(drop);
    };
    current.on('transaction', track);
    setUploading(true);
    setUploadError(null);
    let phase: 'upload' | 'insert' = 'upload';
    try {
      for (const file of files) {
        phase = 'upload';
        const uploaded = await upload(file);
        phase = 'insert';
        if (generation !== uploadGeneration.current || current.isDestroyed || !current.isEditable)
          break;
        const selection = bookmark.resolve(current.state.doc);
        const range =
          drop === undefined
            ? { from: selection.from, to: selection.to }
            : { from: drop, to: drop };
        if (mode === 'image' && !uploaded.mimeType.startsWith('image/'))
          throw new Error('请选择 PNG、JPEG、WebP 或 GIF 图片。');
        if (
          !insertUploadedReference(
            current,
            uploaded,
            range,
            mode !== 'file' && uploaded.mimeType.startsWith('image/'),
          )
        )
          throw new Error('正文插入未完成。');
        // Additional files follow the resource just inserted, rather than replacing it.
        bookmark = current.state.selection.getBookmark();
        if (drop !== undefined) drop = current.state.selection.to;
      }
    } catch (cause: unknown) {
      if (generation === uploadGeneration.current) {
        setUploadErrorPhase(phase);
        setUploadError(
          phase === 'insert'
            ? '文件已上传，但正文插入未完成，请在普通正文位置重试。'
            : cause instanceof Error
              ? `上传失败：${cause.message}`
              : '上传失败，请重试。',
        );
      }
    } finally {
      current.off('transaction', track);
      uploadLock.current = false;
      if (!current.isDestroyed) setUploading(false);
    }
  }

  const editor = useEditor(
    {
      extensions: richTextExtensions(placeholder),
      content: document?.content ?? value,
      contentType: document ? 'json' : 'markdown',
      editable: !disabled,
      editorProps: {
        attributes: {
          class: cn(editorContentClass, 'min-h-0 flex-1 px-3 py-2'),
          'aria-label': ariaLabel,
        },
        handlePaste: (_view, event) => {
          const files = Array.from(event.clipboardData?.files ?? []);
          if (!files.length || !uploadFileRef.current) return false;
          event.preventDefault();
          void uploadFiles(files);
          return true;
        },
        handleDrop: (view, event, _slice, moved) => {
          if (moved) return false;
          const files = Array.from(event.dataTransfer?.files ?? []);
          if (!files.length || !uploadFileRef.current) return false;
          event.preventDefault();
          const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
          void uploadFiles(files, position);
          return true;
        },
      },
      onUpdate: ({ editor: current }) => {
        onChangeRef.current(
          current.isEmpty ? '' : current.getMarkdown(),
          richDocumentSchema.parse({ version: 1, content: current.getJSON() }),
        );
      },
    },
    [],
  );

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);
  useEffect(() => {
    if (!editor || previousFullScreen.current === fullScreen) return;
    previousFullScreen.current = fullScreen;
    const frame = requestAnimationFrame(() => {
      if (!editor.isDestroyed) editor.commands.focus(undefined, { scrollIntoView: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, fullScreen]);

  useEffect(() => {
    if (!editor) return;
    // Permission/pending changes must not emit a content update and restore an old draft.
    editor.setEditable(!disabled, false);
  }, [editor, disabled]);

  // Keep external value changes (form reset, switching records) in sync without
  // re-serialising on every keystroke, which would move the caret.
  useEffect(() => {
    if (!editor) return;
    const current = editor.isEmpty ? '' : editor.getMarkdown();
    if (
      document
        ? JSON.stringify(editor.getJSON()) === JSON.stringify(document.content)
        : current === value
    )
      return;
    uploadGeneration.current++;
    editor.commands.setContent(document?.content ?? value, {
      contentType: document ? 'json' : 'markdown',
      emitUpdate: false,
    });
  }, [editor, value, document]);

  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current?.isActive('bold') ?? false,
      italic: current?.isActive('italic') ?? false,
      strike: current?.isActive('strike') ?? false,
      code: current?.isActive('code') ?? false,
      bulletList: current?.isActive('bulletList') ?? false,
      orderedList: current?.isActive('orderedList') ?? false,
      taskList: current?.isActive('taskList') ?? false,
      blockquote: current?.isActive('blockquote') ?? false,
      codeBlock: current?.isActive('codeBlock') ?? false,
      link: current?.isActive('link') ?? false,
      heading: ([1, 2, 3] as const).find((level) => current?.isActive('heading', { level })) ?? 0,
      canUndo: current?.can().undo() ?? false,
      canRedo: current?.can().redo() ?? false,
    }),
  });

  function openLink() {
    if (!editor) return;
    const attributes: unknown = editor.getAttributes('link');
    const href =
      typeof attributes === 'object' &&
      attributes !== null &&
      'href' in attributes &&
      typeof attributes.href === 'string'
        ? attributes.href
        : '';
    setLinkDraft(href);
    setLinkError(null);
    setLinkOpen(true);
  }

  function applyLink() {
    if (!editor) return;
    const href = linkDraft.trim();
    if (href && !inlineAttachmentId(href) && !/^(https?:\/\/|mailto:|\/(?!\/)|#)/i.test(href)) {
      setLinkError('请输入 http(s)、mailto、站内路径或锚点链接。');
      return;
    }
    const chain = editor.chain().focus().extendMarkRange('link');
    if (href) chain.setLink({ href }).run();
    else chain.unsetLink().run();
    setLinkOpen(false);
  }

  if (!editor) {
    return (
      <div
        role="status"
        aria-label="正在加载编辑器"
        className={cn(
          'flex items-center justify-center rounded-md border border-input bg-background',
          fill && 'min-h-0 flex-1 rounded-none border-0',
        )}
        style={fill || fullScreen ? undefined : { height }}
      >
        <Spinner className="text-muted-foreground" />
      </div>
    );
  }

  const commands = () => editor.chain().focus();

  const content = (
    <div
      className={cn(
        'flex min-w-0 flex-col overflow-hidden bg-background',
        fullScreen
          ? 'h-full min-h-0 flex-1'
          : fill
            ? 'min-h-0 flex-1 rounded-none'
            : 'rounded-md border border-input',
      )}
    >
      {showToolbar && (
        <div
          role="toolbar"
          aria-label={`${ariaLabel}格式工具栏`}
          className="flex shrink-0 flex-wrap items-center gap-0.5 border-b bg-muted/40 px-1 py-1"
        >
          <ToolButton
            label="撤销"
            disabled={!active.canUndo || disabled}
            onClick={() => commands().undo().run()}
          >
            <Undo2 />
          </ToolButton>
          <ToolButton
            label="重做"
            disabled={!active.canRedo || disabled}
            onClick={() => commands().redo().run()}
          >
            <Redo2 />
          </ToolButton>
          <ToolbarDivider />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="文本样式"
                  disabled={disabled}
                />
              }
            >
              <Heading2 data-icon="inline-start" />
              {active.heading ? `标题 ${active.heading}` : '正文'}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-36">
              <DropdownMenuItem onClick={() => commands().setParagraph().run()}>
                正文
              </DropdownMenuItem>
              {([1, 2, 3] as const).map((level) => (
                <DropdownMenuItem
                  key={level}
                  onClick={() => commands().toggleHeading({ level }).run()}
                >
                  标题 {level}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onClick={() => insertSelectedCodeBlock(editor)}>
                独立代码块
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <ToolbarDivider />
          <ToolButton
            label="加粗"
            active={active.bold}
            disabled={disabled}
            onClick={() => commands().toggleBold().run()}
          >
            <Bold />
          </ToolButton>
          <ToolButton
            label="斜体"
            active={active.italic}
            disabled={disabled}
            onClick={() => commands().toggleItalic().run()}
          >
            <Italic />
          </ToolButton>
          <ToolButton
            label="删除线"
            active={active.strike}
            disabled={disabled}
            onClick={() => commands().toggleStrike().run()}
          >
            <Strikethrough />
          </ToolButton>
          <ToolButton
            label="行内代码"
            active={active.code}
            disabled={disabled}
            onClick={() => commands().toggleCode().run()}
          >
            <Code />
          </ToolButton>
          <ToolbarDivider />
          <ToolButton
            label="无序列表"
            active={active.bulletList}
            disabled={disabled}
            onClick={() => commands().toggleBulletList().run()}
          >
            <List />
          </ToolButton>
          <ToolButton
            label="有序列表"
            active={active.orderedList}
            disabled={disabled}
            onClick={() => commands().toggleOrderedList().run()}
          >
            <ListOrdered />
          </ToolButton>
          <ToolButton
            label="任务列表"
            active={active.taskList}
            disabled={disabled}
            onClick={() => commands().toggleTaskList().run()}
          >
            <ListTodo />
          </ToolButton>
          <ToolButton
            label="引用"
            active={active.blockquote}
            disabled={disabled}
            onClick={() => commands().toggleBlockquote().run()}
          >
            <Quote />
          </ToolButton>
          <ToolButton
            label="分隔线"
            disabled={disabled}
            onClick={() => commands().setHorizontalRule().run()}
          >
            <Minus />
          </ToolButton>
          <ToolbarDivider />
          <ToolButton label="链接" active={active.link} disabled={disabled} onClick={openLink}>
            <Link2 />
          </ToolButton>
          <MarkdownTableMenu editor={editor} disabled={disabled} />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Mermaid 图表"
                  title="插入 Mermaid 图表"
                  disabled={disabled}
                  onMouseDown={(event) => event.preventDefault()}
                />
              }
            >
              <Workflow />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuGroup>
                {mermaidTemplates.map((template) => (
                  <DropdownMenuItem
                    key={template.label}
                    onClick={() => insertMermaidCodeBlock(editor, template.source)}
                  >
                    {template.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {uploadFile && (
            <>
              <ToolButton
                label="上传图片"
                disabled={disabled || uploading}
                onClick={() => imageInput.current?.click()}
              >
                <ImagePlus />
              </ToolButton>
              <ToolButton
                label="上传附件"
                disabled={disabled || uploading}
                onClick={() => fileInput.current?.click()}
              >
                {uploading ? <Spinner className="size-3.5" /> : <Paperclip />}
              </ToolButton>
            </>
          )}
          <span className="flex-1" />
          <ToolButton
            label={fullScreen ? '退出全屏' : '全屏编辑'}
            onClick={() => setFullScreen((open) => !open)}
          >
            {fullScreen ? <Minimize2 /> : <Maximize2 />}
          </ToolButton>
        </div>
      )}
      <div
        className={cn(
          'min-h-0 min-w-0',
          (fill || fullScreen) && 'flex-1',
          previewProp === 'live' ? 'grid grid-cols-2 divide-x' : 'flex flex-col',
        )}
        style={
          fill || fullScreen
            ? undefined
            : maxHeight === undefined
              ? { height }
              : { minHeight: height, maxHeight: Math.max(height, maxHeight) }
        }
      >
        <div
          ref={setEditorScrollContainer}
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
        >
          <EditorContent editor={editor} className="flex grow shrink-0 flex-col" />
          {editorScrollContainer && !disabled && (
            <MarkdownTableBubbleMenu editor={editor} scrollContainer={editorScrollContainer} />
          )}
        </div>
        {previewProp === 'live' && (
          <div className="min-h-0 min-w-0 overflow-y-auto px-3 py-2">
            <MarkdownPreview source={value} document={document} />
          </div>
        )}
      </div>
      <input
        ref={imageInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        className="hidden"
        aria-label="选择正文图片"
        tabIndex={-1}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (files.length) void uploadFiles(files, undefined, 'image');
        }}
      />
      <input
        ref={fileInput}
        type="file"
        accept={ATTACHMENT_ACCEPT}
        multiple
        aria-label="选择正文附件"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (files.length) void uploadFiles(files, undefined, 'file');
        }}
      />
      <Dialog
        open={linkOpen}
        onOpenChange={(open) => {
          setLinkOpen(open);
          if (!open) setLinkError(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>链接</DialogTitle>
            <DialogDescription>
              留空可移除当前链接；支持 http(s)、mailto、站内路径和锚点。
            </DialogDescription>
          </DialogHeader>
          <Input
            aria-label="链接地址"
            value={linkDraft}
            placeholder="https://…"
            onChange={(event) => {
              setLinkDraft(event.target.value);
              setLinkError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                applyLink();
              }
            }}
          />
          {linkError && <p className="text-sm text-destructive">{linkError}</p>}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setLinkOpen(false)}>
              取消
            </Button>
            <Button type="button" onClick={applyLink}>
              确定
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(uploadError)}
        onOpenChange={(open) => {
          if (!open) setUploadError(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {uploadErrorPhase === 'insert' ? '正文插入未完成' : '上传未完成'}
            </DialogTitle>
            <DialogDescription>{uploadError}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setUploadError(null)}>
              知道了
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
  return fullScreen ? (
    <Dialog open onOpenChange={setFullScreen}>
      <DialogContent
        scrollable={false}
        showCloseButton={false}
        className="top-0 left-0 h-dvh max-h-none w-screen max-w-none translate-x-0 translate-y-0 gap-0 rounded-none p-0 sm:max-w-none"
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{ariaLabel}全屏编辑</DialogTitle>
          <DialogDescription>按 Escape 或点击退出全屏返回，编辑内容会保留。</DialogDescription>
        </DialogHeader>
        {content}
      </DialogContent>
    </Dialog>
  ) : (
    content
  );
}
