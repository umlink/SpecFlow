import { useEffect, useId, useMemo, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import type { RichDocument } from '@/lib/rich-text';
import { richTextExtensions, editorContentClass } from './rich-text-extensions';
import { markdownReadDocument } from './markdown-read-document';
import { markdownReadExtensions } from './markdown-read-extensions';

export default function RichDocumentPreview({
  document,
  source = '',
  headingPrefix,
}: {
  document?: RichDocument | null;
  source?: string;
  headingPrefix?: string;
}) {
  const id = useId();
  const prefix = headingPrefix ?? `body-${id.replace(/[^a-z\d_-]/gi, '')}`;
  const content = useMemo(
    () => document?.content ?? markdownReadDocument(source, prefix),
    [document, source, prefix],
  );
  const previous = useRef(content);
  const editor = useEditor(
    {
      extensions: [...richTextExtensions('', true), ...markdownReadExtensions],
      content,
      editable: false,
      editorProps: {
        attributes: { class: editorContentClass, 'aria-label': '正文预览', role: 'document' },
      },
    },
    [],
  );
  useEffect(() => {
    if (!editor || editor.isDestroyed || previous.current === content) return;
    previous.current = content;
    editor.commands.setContent(content, { emitUpdate: false });
  }, [editor, content]);
  return <EditorContent editor={editor} />;
}
