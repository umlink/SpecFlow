import { richTextExtensions } from './rich-text-extensions';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  MarkdownEditor,
  insertSelectedCodeBlock,
  insertMermaidCodeBlock,
  insertUploadedReference,
} from './markdown-editor';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { mermaidTemplates } from './mermaid-templates';
import RichDocumentPreview from './rich-document-preview';

vi.mock('./mermaid-block', () => ({
  default: ({ chart }: { chart: string }) => <div data-testid="mermaid-chart">{chart}</div>,
}));

function renderEditor(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

const id = '01900000-0000-7000-8000-000000000001';
it('shows the toolbar by default and allows callers to hide it without replacing the content', async () => {
  const change = vi.fn();
  const view = renderEditor(<MarkdownEditor value="保留正文" onChange={change} ariaLabel="正文" />);
  expect(await screen.findByRole('toolbar', { name: '正文格式工具栏' })).toBeInTheDocument();
  view.rerender(
    <MarkdownEditor value="保留正文" onChange={change} ariaLabel="正文" showToolbar={false} />,
  );
  expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '加粗' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('正文')).toHaveAttribute('contenteditable', 'true');
  expect(screen.getByLabelText('正文')).toHaveTextContent('保留正文');
  view.rerender(<MarkdownEditor value="保留正文" onChange={change} ariaLabel="正文" />);
  expect(screen.getByRole('toolbar', { name: '正文格式工具栏' })).toBeInTheDocument();
  expect(screen.getByLabelText('正文')).toHaveTextContent('保留正文');
  expect(change).not.toHaveBeenCalled();
});

function choose(container: HTMLElement, files: File[], image = false) {
  const input = container.querySelector(
    image ? 'input[aria-label="选择正文图片"]' : 'input[aria-label="选择正文附件"]',
  );
  if (!input) throw new Error('Missing upload input');
  fireEvent.change(input, { target: { files } });
}
it('inserts uploaded files as named links instead of images, using the server MIME type', async () => {
  const upload = vi
    .fn()
    .mockResolvedValue({ id, originalName: '需求.pdf', mimeType: 'application/pdf' });
  const change = vi.fn();
  const { container } = renderEditor(
    <MarkdownEditor value="" onChange={change} ariaLabel="正文" uploadFile={upload} />,
  );
  await screen.findByRole('button', { name: '上传附件' });
  choose(container, [new File(['pdf'], '需求.pdf', { type: 'image/png' })]);
  await waitFor(() => expect(change).toHaveBeenCalled());
  const value: unknown = change.mock.lastCall?.[0];
  expect(value).toContain(`[需求.pdf](aiflow-attachment:${id} "需求.pdf")`);
  expect(value).not.toContain('![');
});
it('inserts uploaded images as body images and preserves them through Markdown loading', async () => {
  const upload = vi.fn().mockResolvedValue({ id, originalName: '截图.png', mimeType: 'image/png' });
  const change = vi.fn();
  const view = renderEditor(
    <MarkdownEditor value="" onChange={change} ariaLabel="正文" uploadFile={upload} />,
  );
  await screen.findByRole('button', { name: '上传附件' });
  choose(view.container, [new File(['image'], '截图.png')], true);
  await waitFor(() => expect(change).toHaveBeenCalled());
  expect(change.mock.lastCall?.[0]).toContain(`![截图.png](aiflow-attachment:${id})`);
});
it('shows upload failures as errors and reopens only for a new upload result', async () => {
  const upload = vi.fn().mockRejectedValue(new Error('连接中断'));
  const change = vi.fn();
  const view = renderEditor(
    <MarkdownEditor value="保留正文" onChange={change} ariaLabel="正文" uploadFile={upload} />,
  );
  await screen.findByRole('button', { name: '上传附件' });
  const file = new File(['pdf'], '资料.pdf');
  choose(view.container, [file]);
  const dialog = await screen.findByRole('alertdialog', { name: '上传未完成' });
  expect(dialog).toHaveAttribute('data-feedback-type', 'error');
  expect(dialog).toHaveTextContent('上传失败：连接中断');
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(screen.getByLabelText('正文')).toHaveTextContent('保留正文');
  expect(change).not.toHaveBeenCalled();
  expect(upload).toHaveBeenCalledOnce();
  view.rerender(
    <MarkdownEditor value="保留正文" onChange={change} ariaLabel="正文" uploadFile={upload} />,
  );
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  choose(view.container, [file]);
  expect(await screen.findByRole('alertdialog', { name: '上传未完成' })).toBeInTheDocument();
  expect(upload).toHaveBeenCalledTimes(2);
});

it('warns when upload succeeded but image insertion failed without losing the document', async () => {
  const upload = vi
    .fn()
    .mockResolvedValue({ id, originalName: '资料.pdf', mimeType: 'application/pdf' });
  const change = vi.fn();
  renderEditor(
    <MarkdownEditor value="保留正文" onChange={change} ariaLabel="正文" uploadFile={upload} />,
  );
  fireEvent.click(await screen.findByRole('button', { name: '全屏编辑' }));
  const editorDialog = await screen.findByRole('dialog', { name: '正文全屏编辑' });
  choose(editorDialog, [new File(['pdf'], '资料.png', { type: 'image/png' })], true);
  const dialog = await screen.findByRole('alertdialog', { name: '正文插入未完成' });
  expect(dialog).toHaveAttribute('data-feedback-type', 'warning');
  expect(dialog).toHaveTextContent('文件已上传，但正文插入未完成');
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(screen.getByLabelText('正文')).toHaveTextContent('保留正文');
  expect(screen.getByRole('button', { name: '上传图片' })).toBeEnabled();
  expect(change).not.toHaveBeenCalled();
  expect(upload).toHaveBeenCalledOnce();
});

it('does not insert a late upload into a replacement document', async () => {
  let resolveUpload:
    ((value: { id: string; originalName: string; mimeType: string }) => void) | undefined;
  const upload = vi.fn(
    () =>
      new Promise<{ id: string; originalName: string; mimeType: string }>((resolve) => {
        resolveUpload = resolve;
      }),
  );
  const change = vi.fn();
  const view = renderEditor(
    <MarkdownEditor value="旧正文" onChange={change} ariaLabel="正文" uploadFile={upload} />,
  );
  await screen.findByRole('button', { name: '上传附件' });
  choose(view.container, [new File(['pdf'], '资料.pdf')]);
  await waitFor(() => expect(upload).toHaveBeenCalledOnce());
  view.rerender(
    <MarkdownEditor value="新正文" onChange={change} ariaLabel="正文" uploadFile={upload} />,
  );
  resolveUpload?.({ id, originalName: '资料.pdf', mimeType: 'application/pdf' });
  await waitFor(() => expect(screen.getByRole('button', { name: '上传附件' })).toBeEnabled());
  expect(
    change.mock.calls.every(
      ([value]) => typeof value === 'string' && !value.includes('aiflow-attachment:'),
    ),
  ).toBe(true);
  expect(screen.getByLabelText('正文')).toHaveTextContent('新正文');
});

it('converts only selected text to a code block, preserving both surrounding fragments', () => {
  const editor = new Editor({ extensions: [StarterKit], content: '<p>before selected after</p>' });
  editor.commands.setTextSelection({ from: 8, to: 16 });
  insertSelectedCodeBlock(editor);
  expect(editor.getJSON().content).toMatchObject([
    { type: 'paragraph', content: [{ text: 'before ' }] },
    { type: 'codeBlock', content: [{ text: 'selected' }] },
    { type: 'paragraph', content: [{ text: ' after' }] },
  ]);
  editor.commands.undo();
  expect(editor.getText()).toBe('before selected after');
  editor.destroy();
});
it('inserts an empty code block at the caret without converting surrounding text', () => {
  const editor = new Editor({ extensions: [StarterKit], content: '<p>before after</p>' });
  editor.commands.setTextSelection(8);
  insertSelectedCodeBlock(editor);
  expect(editor.getJSON().content).toMatchObject([
    { type: 'paragraph', content: [{ text: 'before ' }] },
    { type: 'codeBlock' },
    { type: 'paragraph', content: [{ text: 'after' }] },
  ]);
  editor.destroy();
});

it('inserts a file uploaded from a code-block caret as an ordinary file link without corrupting the code block', () => {
  const editor = new Editor({
    extensions: [StarterKit.configure({ link: { protocols: ['aiflow-attachment'] } })],
    content: '<pre><code>existing code</code></pre>',
  });
  editor.commands.setTextSelection(5);
  expect(() =>
    insertUploadedReference(
      editor,
      {
        id,
        originalName: '工时.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      },
      { from: 5, to: 5 },
      false,
    ),
  ).not.toThrow();
  expect(() => editor.state.doc.check()).not.toThrow();
  expect(editor.getHTML()).toContain(`href="aiflow-attachment:${id}"`);
  expect(editor.getText()).toContain('existing code');
  editor.destroy();
});

it('loads standalone legacy Markdown images into valid paragraphs before attaching files', () => {
  const editor = new Editor({
    extensions: richTextExtensions(),
    content: `before\n\n![截图](aiflow-attachment:${id})\n\nafter`,
    contentType: 'markdown',
  });
  expect(() => editor.state.doc.check()).not.toThrow();
  const end = editor.state.doc.content.size - 1;
  expect(() =>
    insertUploadedReference(
      editor,
      { id, originalName: '说明.md', mimeType: 'text/markdown' },
      { from: end, to: end },
      false,
    ),
  ).not.toThrow();
  expect(() => editor.state.doc.check()).not.toThrow();
  editor.destroy();
});

it('inserts a Mermaid sample between surrounding text and preserves its language across JSON and Markdown', () => {
  const editor = new Editor({
    extensions: richTextExtensions(),
    content: '<p>before after</p>',
  });
  editor.commands.setTextSelection(8);
  insertMermaidCodeBlock(editor, mermaidTemplates[0].source);
  const document = editor.getJSON();
  expect(document.content).toMatchObject([
    { type: 'paragraph', content: [{ text: 'before ' }] },
    {
      type: 'codeBlock',
      attrs: { language: 'mermaid' },
      content: [{ type: 'text' }],
    },
    { type: 'paragraph', content: [{ text: 'after' }] },
  ]);
  expect(editor.state.doc.child(1).textContent).toContain('flowchart TD');
  const markdown = editor.getMarkdown();
  expect(markdown).toContain('```mermaid\nflowchart TD');
  editor.commands.undo();
  expect(editor.getText()).toBe('before after');
  editor.commands.redo();
  expect(editor.getJSON()).toEqual(document);
  editor.commands.setContent(markdown, { contentType: 'markdown' });
  expect(editor.getJSON()).toEqual(document);
  editor.commands.setContent(document);
  expect(editor.getMarkdown()).toBe(markdown);
  editor.destroy();
});

it('inserts the chosen type after an existing code block without replacing its source', () => {
  const editor = new Editor({
    extensions: richTextExtensions(),
    content: '<pre><code>existing code</code></pre>',
  });
  editor.commands.setTextSelection(3);
  insertMermaidCodeBlock(editor, mermaidTemplates[1].source);
  expect(editor.getJSON().content?.slice(0, 2)).toMatchObject([
    { type: 'codeBlock', content: [{ text: 'existing code' }] },
    {
      type: 'codeBlock',
      attrs: { language: 'mermaid' },
      content: [{ text: mermaidTemplates[1].source }],
    },
  ]);
  editor.commands.undo();
  expect(editor.state.doc.firstChild?.textContent).toBe('existing code');
  expect(editor.getJSON().content?.filter((node) => node.type === 'codeBlock')).toHaveLength(1);
  editor.destroy();
});

it('replaces only selected text when inserting a chosen Mermaid template', () => {
  const editor = new Editor({
    extensions: richTextExtensions(),
    content: '<p>before selected after</p>',
  });
  editor.commands.setTextSelection({ from: 8, to: 16 });
  insertMermaidCodeBlock(editor, mermaidTemplates[2].source);
  expect(editor.getJSON().content).toMatchObject([
    { type: 'paragraph', content: [{ text: 'before ' }] },
    { type: 'codeBlock', content: [{ text: mermaidTemplates[2].source }] },
    { type: 'paragraph', content: [{ text: ' after' }] },
  ]);
  editor.destroy();
});

it.each(mermaidTemplates)('preserves $label source through Markdown and JSON', (template) => {
  const editor = new Editor({ extensions: richTextExtensions(), content: '<p></p>' });
  insertMermaidCodeBlock(editor, template.source);
  const saved = editor.getJSON();
  expect(saved.content?.[0]).toMatchObject({
    type: 'codeBlock',
    attrs: { language: 'mermaid' },
    content: [{ type: 'text', text: template.source }],
  });
  const markdown = editor.getMarkdown();
  expect(markdown).toContain('```mermaid\n' + template.source);
  editor.commands.setContent(markdown, { contentType: 'markdown' });
  expect(editor.state.doc.firstChild?.textContent).toBe(template.source);
  editor.commands.setContent(saved);
  expect(editor.getMarkdown()).toBe(markdown);
  editor.destroy();
});

it('switches Mermaid source and preview without changing the saved document or losing the code DOM', async () => {
  const change = vi.fn();
  const { container } = renderEditor(
    <MarkdownEditor
      value={'```mermaid\nflowchart LR\n  A --> B\n```'}
      onChange={change}
      ariaLabel="正文"
    />,
  );
  const source = await screen.findByRole('tab', { name: '源码' });
  const code = container.querySelector('code.language-mermaid');
  expect(code).toBeVisible();
  change.mockClear();
  fireEvent.click(screen.getByRole('tab', { name: '预览' }));
  expect(await screen.findByTestId('mermaid-chart')).toHaveTextContent('flowchart LR A --> B');
  expect(code).not.toBeVisible();
  expect(code).toBeInTheDocument();
  fireEvent.click(source);
  expect(code).toBeVisible();
  expect(change).not.toHaveBeenCalled();
});

it('disables Mermaid insertion for a read-only editor', async () => {
  renderEditor(<MarkdownEditor value="正文" onChange={vi.fn()} ariaLabel="正文" disabled />);
  expect(await screen.findByRole('button', { name: 'Mermaid 图表' })).toBeDisabled();
});

it('renders read-only diagrams with a hidden ProseMirror source target', async () => {
  const chart = 'flowchart LR\n  A --> B';
  const { container } = renderEditor(
    <RichDocumentPreview
      document={{
        version: 1,
        content: {
          type: 'doc',
          content: [
            {
              type: 'codeBlock',
              attrs: { language: 'mermaid' },
              content: [{ type: 'text', text: chart }],
            },
          ],
        },
      }}
    />,
  );
  expect(await screen.findByTestId('mermaid-chart')).toHaveTextContent('flowchart LR A --> B');
  const source = container.querySelector('[data-node-view-content]');
  expect(source).toHaveTextContent('flowchart LR A --> B');
  expect(source).not.toBeVisible();
  expect(container.querySelector('.node-codeBlock > [data-node-view-content-react]')).toBeNull();
});

it('resets a submitted Markdown draft without restoring content when pending ends', async () => {
  const change = vi.fn();
  const view = renderEditor(
    <MarkdownEditor value="已提交正文" onChange={change} ariaLabel="评论" disabled />,
  );
  view.rerender(<MarkdownEditor value="" onChange={change} ariaLabel="评论" />);
  await waitFor(() => expect(screen.getByLabelText('评论')).toHaveTextContent(''));
  expect(screen.getByLabelText('评论')).not.toHaveTextContent('已提交正文');
  expect(change).not.toHaveBeenCalled();
});
