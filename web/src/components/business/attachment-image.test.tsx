import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AttachmentMediaProvider, InlineImage } from './attachment-image';
import { MarkdownPreview } from './markdown-preview';

const REF = 'aiflow-attachment:01a18000-0000-7000-8000-0000000000a1';
const URL = 'blob:https://localhost/preview';
let loader = vi.fn();

function harness(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AttachmentMediaProvider
        tenantId="01900000-0000-7000-8000-000000000002"
        projectId="01900000-0000-7000-8000-000000000003"
        loader={loader}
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
    expect(screen.getByText('（内嵌图片，见附件面板）')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('explains an unreachable attachment instead of showing a broken image', async () => {
    loader.mockRejectedValue(new Error('gone'));
    harness(<InlineImage src={REF} alt="被删除" />);
    expect(await screen.findByText(/内嵌图片无法加载/)).toBeInTheDocument();
  });

  it('survives the sanitizer and renders through the loader in Markdown', async () => {
    loader.mockResolvedValue(URL);
    harness(<MarkdownPreview source={`描述正文\n\n![看板截图](${REF})`} />);
    expect(await screen.findByRole('img', { name: '看板截图' })).toBeInTheDocument();
  });
});
