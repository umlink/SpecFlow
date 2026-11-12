import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MarkdownPreview } from './markdown-preview';
import { MarkdownEditor } from './markdown-editor';

afterEach(() => vi.unstubAllGlobals());
function clipboard(writeText = vi.fn().mockResolvedValue(undefined)) {
  const { userAgent, platform } = window.navigator;
  vi.stubGlobal('navigator', { userAgent, platform, clipboard: { writeText } });
  return writeText;
}
it('copies fenced source with indentation, special characters and line breaks; inline code has no button', async () => {
  const write = clipboard();
  const { rerender } = render(
    <MarkdownPreview source={'`inline`\n\n```shell\n  echo "$TOKEN"\nnext\n```'} />,
  );
  expect(await screen.findAllByRole('button', { name: '复制代码' })).toHaveLength(1);
  fireEvent.click(await screen.findByRole('button', { name: '复制代码' }));
  await waitFor(() => expect(write).toHaveBeenCalledWith('  echo "$TOKEN"\nnext\n'));
  expect(await screen.findByText('已复制')).toBeInTheDocument();
  rerender(<MarkdownPreview source={'```shell\necho new-client\n```'} />);
  expect(screen.queryByText('已复制')).not.toBeInTheDocument();
});
it('reports clipboard rejection and keeps the code selectable', async () => {
  clipboard(vi.fn().mockRejectedValue(new Error('denied')));
  render(<MarkdownPreview source={'```\nsource\n```'} />);
  fireEvent.click(await screen.findByRole('button', { name: '复制代码' }));
  expect(await screen.findByText('复制失败，请选中下方代码手动复制。')).toBeInTheDocument();
  expect(screen.getByText('source')).toBeInTheDocument();
});
it('shares the same copy behavior with the Markdown editor preview', async () => {
  const write = clipboard();
  render(
    <MarkdownEditor
      value={'```json\n{"a":1}\n```'}
      onChange={() => undefined}
      ariaLabel="编辑正文"
      preview="live"
    />,
  );
  fireEvent.click(await screen.findByRole('button', { name: '复制代码' }));
  await waitFor(() => expect(write).toHaveBeenCalledWith('{"a":1}\n'));
});

it('renders authoritative JSON with merged cells and keeps code-copy behavior', async () => {
  const write = clipboard();
  render(
    <MarkdownPreview
      source="stale Markdown"
      document={{
        version: 1,
        content: {
          type: 'doc',
          content: [
            {
              type: 'table',
              content: [
                {
                  type: 'tableRow',
                  content: [
                    {
                      type: 'tableHeader',
                      attrs: { colspan: 2, rowspan: 1, colwidth: [120, 240] },
                      content: [
                        { type: 'paragraph', content: [{ type: 'text', text: 'merged cell' }] },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              type: 'codeBlock',
              attrs: { language: 'shell' },
              content: [{ type: 'text', text: 'echo JSON' }],
            },
          ],
        },
      }}
    />,
  );
  expect(await screen.findByRole('columnheader', { name: 'merged cell' })).toHaveAttribute(
    'colspan',
    '2',
  );
  expect(screen.queryByText('stale Markdown')).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: '复制代码' }));
  await waitFor(() => expect(write).toHaveBeenCalledWith('echo JSON\n'));
});
