import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AttachmentMediaProvider, AttachmentThumb, InlineImage } from './attachment-image';
import { MarkdownPreview } from './markdown-preview';

const REF = 'aiflow-attachment:01a18000-0000-7000-8000-0000000000a1';
const URL = 'blob:https://localhost/preview';
let loader = vi.fn();
const fileHref = (id: string, name: string) =>
  `/attachments/${id}?name=${encodeURIComponent(name)}`;

function harness(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AttachmentMediaProvider
        tenantId="01900000-0000-7000-8000-000000000002"
        projectId="01900000-0000-7000-8000-000000000003"
        loader={loader}
        fileHref={fileHref}
      >
        {ui}
      </AttachmentMediaProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  loader = vi.fn();
});

describe('inline attachment images', () => {
  it('renders the fetched blob when a provider supplies the loader', async () => {
    loader.mockResolvedValue(URL);
    harness(<InlineImage src={REF} alt="看板截图" />);
    expect(await screen.findByRole('img', { name: '看板截图' })).toHaveAttribute('src', URL);
    expect(loader).toHaveBeenCalledWith('01a18000-0000-7000-8000-0000000000a1');
  });

  it('keeps the placeholder without a provider so external URLs never load', () => {
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <InlineImage src="https://evil.example/x.png" alt="外链" />
      </QueryClientProvider>,
    );
    expect(screen.getByText('（正文图片暂不可用）')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(loader).not.toHaveBeenCalled();
  });

  it('reports an unreachable attachment once without retrying on dismissal', async () => {
    loader.mockRejectedValue(new Error('gone'));
    harness(<InlineImage src={REF} alt="被删除" />);
    const dialog = await screen.findByRole('alertdialog', { name: '图片加载未完成' });
    expect(dialog).toHaveAttribute('data-feedback-type', 'error');
    expect(dialog).toHaveTextContent('内嵌图片无法加载或已无权访问。');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(loader).toHaveBeenCalledOnce();
  });

  it('shows one failure dialog for repeated references to the same attachment', async () => {
    loader.mockRejectedValue(new Error('gone'));
    harness(
      <>
        <InlineImage src={REF} alt="首处截图" />
        <InlineImage src={REF} alt="再次引用的截图" />
      </>,
    );
    expect(await screen.findAllByRole('alertdialog', { hidden: true })).toHaveLength(1);
    expect(screen.getByRole('alertdialog', { name: '图片加载未完成' })).toBeInTheDocument();
    expect(loader).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog', { hidden: true })).not.toBeInTheDocument(),
    );
    expect(loader).toHaveBeenCalledOnce();
  });

  it('keeps thumbnail query failures silent', async () => {
    loader.mockRejectedValue(new Error('gone'));
    harness(
      <AttachmentThumb
        attachmentId="01a18000-0000-7000-8000-0000000000a1"
        name="被删除"
        onOpen={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    expect(loader).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('preserves the protected attachment reference through Markdown and renders through the loader', async () => {
    loader.mockResolvedValue(URL);
    harness(<MarkdownPreview source={`描述正文\n\n![看板截图](${REF})`} />);
    expect(await screen.findByRole('img', { name: '看板截图' })).toBeInTheDocument();
  });
});

it('renders a named file link that opens an independently authorized page in a new tab', async () => {
  harness(<MarkdownPreview source={`[需求文档.pdf](${REF})`} />);
  const link = await screen.findByRole('link', { name: '需求文档.pdf' });
  expect(link).toHaveAttribute(
    'href',
    fileHref('01a18000-0000-7000-8000-0000000000a1', '需求文档.pdf'),
  );
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(link.querySelector('svg')).toHaveClass('text-red-600');
  expect(loader).not.toHaveBeenCalled();
});

it('reads persisted width and opens an independent full-size preview', async () => {
  loader.mockResolvedValue(URL);
  harness(<MarkdownPreview source={`![截图](${REF} "[aiflow-width=480]")`} />);
  const image = await screen.findByRole('img', { name: '截图' });
  expect(image).toHaveStyle({ width: '480px', height: 'auto' });
  fireEvent.click(screen.getByRole('button', { name: '预览图片 截图' }));
  expect(await screen.findByRole('dialog', { name: '截图' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
