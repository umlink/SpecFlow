import { useRef, useState } from 'react';
import MDEditor, { getCommands, type ICommand, type TextAreaTextApi } from '@uiw/react-md-editor';
import { Paperclip } from 'lucide-react';
import {
  markdownComponents,
  markdownRehypePlugins,
  markdownRemarkPlugins,
  markdownUrlTransform,
} from './markdown-render';
// Editor chrome + the wmde-markdown styles used by the shared preview pipeline.
import '@uiw/react-md-editor/markdown-editor.css';
import '@uiw/react-markdown-preview/markdown.css';

export type UploadedReference = { id: string; originalName: string };

let uploadSeq = 0;

/**
 * Common description editor wrapping @uiw/react-md-editor. Value stays a plain
 * Markdown string; the preview pane shares the sanitised pipeline with the
 * read-side MarkdownPreview. Attachment upload is injected as `uploadFile` so
 * this layer stays decoupled from the work-items API; the uploaded reference
 * uses the same `aiflow-attachment:` scheme the backend derives from the body.
 */
export function MarkdownEditor({
  value,
  onChange,
  ariaLabel,
  placeholder,
  disabled,
  uploadFile,
  height = 260,
  fill = false,
  preview: previewProp = 'edit',
}: {
  value: string;
  onChange: (next: string) => void;
  ariaLabel: string;
  placeholder?: string;
  disabled?: boolean;
  /** Provided only where attachments are allowed; hides the upload command otherwise. */
  uploadFile?: (file: File) => Promise<UploadedReference>;
  height?: number;
  fill?: boolean;
  preview?: 'edit' | 'live';
}) {
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const pendingCommand = useRef<{ api?: TextAreaTextApi }>({});

  // Tracks the newest committed document text synchronously so async upload
  // completion can patch the placeholder even after rapid further edits.
  const latestRef = useRef(value);

  function handleChange(next: string) {
    latestRef.current = next;
    onChange(next);
  }

  function placeholderFor(file: File): string {
    return `![${file.name}](aiflow-attachment:uploading-${(uploadSeq += 1)})`;
  }

  function insertAtSelection(text: string) {
    // New text must land in the stored document, not only the DOM textarea.
    const current = latestRef.current;
    const separator = current && !current.endsWith('\n') ? '\n\n' : '';
    handleChange(current + separator + text);
  }

  const uploadCommand: ICommand = {
    name: 'upload-attachment',
    keyCommand: 'upload-attachment',
    buttonProps: { 'aria-label': '上传附件', disabled: disabled || uploading || !uploadFile },
    icon: <Paperclip className="size-4" />,
    execute: (_state, api) => {
      if (!uploadFile || uploading || !api) return;
      pendingCommand.current.api = api;
      fileInput.current?.click();
    },
  };

  async function handleFiles(files: File[]) {
    const file = files[0];
    if (!file || !uploadFile) return;
    const placeholder = placeholderFor(file);
    const api = pendingCommand.current.api;
    if (api) {
      api.replaceSelection(placeholder);
      pendingCommand.current.api = undefined;
    } else {
      insertAtSelection(placeholder);
    }
    setUploading(true);
    setError(null);
    try {
      const uploaded = await uploadFile(file);
      const final = `![${uploaded.originalName}](aiflow-attachment:${uploaded.id})`;
      if (latestRef.current.includes(placeholder)) {
        handleChange(latestRef.current.replace(placeholder, final));
      }
    } catch (uploadError) {
      if (latestRef.current.includes(placeholder)) {
        handleChange(latestRef.current.replace(placeholder, ''));
      }
      setError(
        uploadError instanceof Error ? `上传失败：${uploadError.message}` : '上传失败，请重试。',
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div
      data-color-mode="light"
      className={
        fill
          ? 'flex min-h-0 flex-1 flex-col overflow-hidden rounded-none [&_.w-md-editor]:min-h-0 [&_.w-md-editor]:flex-1 [&_.w-md-editor]:rounded-none [&_.w-md-editor]:shadow-none'
          : 'rounded-md border border-input'
      }
    >
      {error ? (
        <p role="alert" className="px-3 pt-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}
      <MDEditor
        value={value}
        onChange={(next) => handleChange(next ?? '')}
        preview={previewProp}
        height={fill ? '100%' : height}
        minHeight={fill ? 0 : undefined}
        visibleDragbar={!fill}
        commands={uploadFile ? [...getCommands(), uploadCommand] : getCommands()}
        textareaProps={{
          'aria-label': ariaLabel,
          placeholder,
          disabled,
          onPaste: (event) => {
            const files = Array.from(event.clipboardData.files);
            if (!files.length || !uploadFile || disabled) return;
            event.preventDefault();
            void handleFiles(files);
          },
        }}
        previewOptions={{
          remarkPlugins: markdownRemarkPlugins,
          urlTransform: markdownUrlTransform,
          rehypePlugins: markdownRehypePlugins,
          components: markdownComponents,
        }}
      />
      <input
        ref={fileInput}
        type="file"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (files.length) void handleFiles(files);
        }}
      />
    </div>
  );
}
