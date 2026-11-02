import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MarkdownPreview } from './markdown-preview';
import { MarkdownEditor } from './markdown-editor';

afterEach(() => vi.unstubAllGlobals());
function clipboard(writeText = vi.fn().mockResolvedValue(undefined)) {
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  return writeText;
}
it('copies fenced source with indentation, special characters and line breaks; inline code has no button', async () => {
  const write = clipboard();
  const { rerender } = render(
    <MarkdownPreview source={'`inline`\n\n```shell\n  echo "$TOKEN"\nnext\n```'} />,
  );
  expect(screen.getAllByRole('button', { name: '复制代码' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: '复制代码' }));
  await waitFor(() => expect(write).toHaveBeenCalledWith('  echo "$TOKEN"\nnext\n'));
  expect(await screen.findByText('已复制')).toBeInTheDocument();
  rerender(<MarkdownPreview source={'```shell\necho new-client\n```'} />);
  expect(screen.queryByText('已复制')).not.toBeInTheDocument();
});
it('reports clipboard rejection and keeps the code selectable', async () => {
  clipboard(vi.fn().mockRejectedValue(new Error('denied')));
  render(<MarkdownPreview source={'```\nsource\n```'} />);
  fireEvent.click(screen.getByRole('button', { name: '复制代码' }));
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
