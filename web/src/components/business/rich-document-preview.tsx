import { useEffect, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import type { RichDocument } from '@/lib/rich-text';
import { richTextExtensions, editorContentClass } from './rich-text-extensions';
export default function RichDocumentPreview({ document }: { document: RichDocument }) {
  const previous = useRef(document);
  const editor = useEditor(
    {
      extensions: richTextExtensions('', true),
      content: document.content,
      editable: false,
      editorProps: { attributes: { class: editorContentClass, 'aria-label': '正文预览' } },
    },
    [],
  );
  useEffect(() => {
    if (!editor || editor.isDestroyed || previous.current === document) return;
    previous.current = document;
    editor.commands.setContent(document.content, { emitUpdate: false });
  }, [editor, document]);
  return <EditorContent editor={editor} />;
}
