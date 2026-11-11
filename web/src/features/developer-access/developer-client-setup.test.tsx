import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { DeveloperClientSetup } from './developer-client-setup';

const fixture = vi.hoisted((): { markdown: string; documents?: unknown } => ({ markdown: '' }));
vi.mock('./guides-api', () => ({
  tenantGuidesQuery: () => ({
    queryKey: ['guides'],
    queryFn: () => Promise.resolve({ items: [{ id: 'guide', name: '客户端教程' }], total: 1 }),
  }),
  tenantGuideQuery: () => ({
    queryKey: ['guide'],
    queryFn: () =>
      Promise.resolve({
        name: '客户端教程',
        updatedAt: '2026-11-11T00:00:00Z',
        markdown: fixture.markdown,
        documents: fixture.documents,
      }),
  }),
}));

it.each(['script', 'rich-document'])(
  'hides obsolete %s instructions without a server migration',
  async (kind) => {
    fixture.markdown = kind === 'script' ? 'node scripts/aiflow.mjs login' : '普通说明';
    fixture.documents =
      kind === 'rich-document'
        ? {
            markdown: {
              version: 1,
              content: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: '{{skillScriptDownloadUrl}}' }],
                  },
                ],
              },
            },
          }
        : undefined;
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={cache}>
        <DeveloperClientSetup tenantId="organization" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('此旧接入教程已停用')).toBeInTheDocument();
    expect(screen.queryByText('node scripts/aiflow.mjs login')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '下载完整 SpecFlow 文档包' })).toHaveAttribute(
      'href',
      window.location.origin + '/skills/specflow.zip',
    );
  },
);
