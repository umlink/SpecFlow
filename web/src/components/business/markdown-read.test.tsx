import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { MarkdownPreview } from './markdown-preview';
import { safeBodyHref } from './markdown-read-document';

it('renders six heading levels and preserves source-line anchors including setext headings', () => {
  const { container } = render(
    <MarkdownPreview
      headingPrefix="prd"
      source={'Title\n=====\n\n## Two\n\n### Three\n\n#### Four\n\n##### Five\n\n###### Six'}
    />,
  );
  for (let level = 1; level <= 6; level++)
    expect(screen.getByRole('heading', { level })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Title' })).toHaveAttribute('id', 'prd-line-1');
  expect(screen.getByRole('heading', { name: 'Six' })).toHaveAttribute('id', 'prd-line-12');
  expect(container.querySelector('.tiptap[contenteditable="false"]')).toBeInTheDocument();
});
it('keeps GFM tables, alignment, references, nested lists, task states and hard line breaks', async () => {
  const { container } = render(
    <MarkdownPreview
      source={
        '| Left | Right |\n| :--- | ---: |\n| **bold** | [docs][site] |\n\n[site]: https://example.test\n\n3. third\n   - nested\n\n- [x] done\n- [ ] open\n\na  \nb'
      }
    />,
  );
  expect(screen.getByRole('columnheader', { name: 'Right' })).toHaveStyle({ textAlign: 'right' });
  expect(await screen.findByRole('link', { name: 'docs' })).toHaveAttribute(
    'href',
    'https://example.test',
  );
  expect(container.querySelector('ol')).toHaveAttribute('start', '3');
  expect(screen.getByText('nested')).toBeInTheDocument();
  expect(container.querySelector('input[type="checkbox"]:checked')).toBeInTheDocument();
  expect(container.querySelector('br')).toBeInTheDocument();
});
it('renders inline/display math safely and preserves it while the source updates', () => {
  const { container, rerender } = render(
    <MarkdownPreview source={'Inline $E=mc^2$\n\n$$\n\\frac{1}{2}\n$$'} />,
  );
  expect(container.querySelectorAll('.katex')).toHaveLength(2);
  expect(container.querySelector('[data-math="readBlockMath"]')).toBeInTheDocument();
  rerender(<MarkdownPreview source={'Math $x+y$'} />);
  expect(container.querySelectorAll('.katex')).toHaveLength(1);
  expect(container.textContent).not.toContain('Inline');
});
it('renders repeated footnote references, nested content, targets and backlinks with unique IDs per preview', () => {
  const source = 'A[^note], B[^note].\n\n[^note]: **Detailed** note.\n\n    Second paragraph.';
  const { container } = render(
    <>
      <MarkdownPreview source={source} />
      <MarkdownPreview source={source} />
    </>,
  );
  const ids = Array.from(container.querySelectorAll('[id]'), (el) => el.id);
  expect(new Set(ids).size).toBe(ids.length);
  const refs = container.querySelectorAll('a[data-footnote-ref]');
  expect(refs).toHaveLength(4);
  for (const ref of refs)
    expect(document.getElementById(ref.getAttribute('href')?.slice(1) ?? '')).toBeInTheDocument();
  expect(screen.getAllByText('Detailed')).toHaveLength(2);
  expect(screen.getAllByRole('link', { name: '返回脚注引用 2' })).toHaveLength(2);
});
it('drops raw executable HTML, unsafe links and external images, including reference forms and TeX URLs', async () => {
  const { container } = render(
    <MarkdownPreview
      source={
        '<script>alert(1)</script>\n\n[safe](https://example.test) [bad](javascript:alert%281%29)\n\n![external](https://example.test/tracker.png)\n\n$\\href{javascript:alert(1)}{click}$\n\n<img src=x onerror=alert(1)>'
      }
    />,
  );
  expect(container.querySelector('script,img[src],iframe,[onerror]')).not.toBeInTheDocument();
  expect(container.querySelector('a[href^="javascript:"]')).not.toBeInTheDocument();
  expect(await screen.findByRole('link', { name: 'safe' })).toHaveAttribute(
    'href',
    'https://example.test',
  );
});
it('does not change task list state in a read-only preview', () => {
  const { container } = render(<MarkdownPreview source={'- [ ] pending'} />);
  const input = container.querySelector('input');
  if (!input) throw new Error('Missing task checkbox');
  fireEvent.click(input);
  expect(input).not.toBeChecked();
});

it.each([
  'javascript:alert(1)',
  'java\nscript:alert(1)',
  '\u0000javascript:alert(1)',
  'data:text/html,<script>x</script>',
  'vbscript:msgbox(1)',
])('rejects executable body URL %s', (url) => {
  expect(safeBodyHref(url)).toBe('');
});
it.each([
  'https://example.test',
  'mailto:user@example.test',
  '#section',
  '/relative/path',
  'irc://example.test',
  'ircs://example.test',
  'xmpp:user@example.test',
])('preserves existing safe body URL %s', (url) => {
  expect(safeBodyHref(url)).toBe(url);
});
