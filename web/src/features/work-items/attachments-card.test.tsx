import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as api from './api';
import { DocumentAttachmentsCard } from './attachments-card';
import { attachmentSchema } from './schemas';

vi.mock('./api');
const writeText = vi.fn();
const tenantId = '01900000-0000-7000-8000-000000000002';
const projectId = '01900000-0000-7000-8000-000000000003';
const taskId = '01900000-0000-7000-8000-0000000000e2';

function attachment(overrides: Record<string, unknown> = {}) {
  return {
    id: '01a18000-0000-7000-8000-0000000000a1',
    originalName: '看板截图.png',
    mimeType: 'image/png',
    sizeBytes: 2048,
    uploaderId: '01900000-0000-7000-8000-000000000001',
    status: 'active',
    expiresAt: null,
    createdAt: '2026-10-29T00:00:00.000Z',
    contentPath: '/content',
    stableReference: 'aiflow-attachment:01a18000-0000-7000-8000-0000000000a1',
    referenceId: '01a18000-0000-7000-8000-0000000000b1',
    referenceType: 'mount',
    ...overrides,
  };
}

let items: ReturnType<typeof attachment>[] = [];
vi.mock('./queries', () => ({
  documentKeys: { attachments: () => ['attachments'] },
  documentAttachmentsQuery: () => ({
    queryKey: ['attachments', items.length],
    queryFn: () => Promise.resolve({ items }),
  }),
}));

const changed = vi.fn(() => Promise.resolve());
const attach = vi.fn(() => Promise.resolve());
function harness(disabled = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DocumentAttachmentsCard
        tenantId={tenantId}
        projectId={projectId}
        documentType="task"
        documentId={taskId}
        entityLabel="任务"
        version={7}
        onChanged={changed}
        disabled={disabled}
        onAttach={attach}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  items = [attachment()];
  changed.mockReset().mockResolvedValue(undefined);
  attach.mockReset().mockResolvedValue(undefined);
  writeText.mockReset().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
});

it('preserves confirmed mounts when another upload starts before detail refresh finishes', async () => {
  let finishRead = () => {};
  const pending = new Promise<void>((resolve) => {
    finishRead = resolve;
  });
  changed.mockReturnValue(pending);
  const first = attachmentSchema.parse(attachment({ id: '01a18000-0000-7000-8000-0000000000a2' }));
  const second = attachmentSchema.parse(attachment({ id: '01a18000-0000-7000-8000-0000000000a3' }));
  vi.mocked(api.uploadAttachment)
    .mockReset()
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce(second);
  try {
    harness();
    await screen.findByText('看板截图.png');
    const input = screen.getByLabelText('选择要上传的文件');
    fireEvent.change(input, { target: { files: [new File(['1'], 'first.png')] } });
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: '上传附件' })).toBeEnabled());
    fireEvent.change(input, { target: { files: [new File(['2'], 'second.png')] } });
    await waitFor(() => expect(attach).toHaveBeenCalledTimes(2));
    expect(attach).toHaveBeenLastCalledWith([items[0]?.id, first.id, second.id]);
  } finally {
    await act(async () => {
      finishRead();
      await pending;
    });
  }
});

it('ends attachment saving before detail refresh and retries only the failed reads', async () => {
  let failRead = () => {};
  const pending = new Promise<void>((_resolve, reject) => {
    failRead = () => reject(new Error('Detail unavailable'));
  });
  changed.mockReturnValueOnce(pending);
  vi.mocked(api.unlinkAttachmentReference).mockClear().mockResolvedValue(undefined);
  try {
    harness();
    fireEvent.click(await screen.findByRole('button', { name: /移除 看板截图.png 的挂载/ }));
    fireEvent.click(screen.getByRole('button', { name: '确认移除' }));
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: '上传附件' })).toBeEnabled());
    await act(async () => {
      failRead();
      await pending.catch(() => undefined);
    });
    await screen.findByText('附件已保存，界面未同步');
    fireEvent.click(screen.getByRole('button', { name: '重新同步' }));
    await waitFor(() =>
      expect(screen.queryByText('附件已保存，界面未同步')).not.toBeInTheDocument(),
    );
    expect(changed).toHaveBeenCalledTimes(2);
    expect(api.unlinkAttachmentReference).toHaveBeenCalledTimes(1);
  } finally {
    failRead();
  }
});

describe('attachment inline reference', () => {
  it('copies the exact Markdown the server parses as an inline image', async () => {
    harness();
    const button = await screen.findByRole('button', { name: /复制 看板截图.png 的正文引用/ });
    fireEvent.click(button);
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        '![看板截图.png](aiflow-attachment:01a18000-0000-7000-8000-0000000000a1)',
      ),
    );
    expect(await screen.findByText('已复制')).toBeInTheDocument();
  });

  it('does not offer an image reference for non-image attachments', async () => {
    items = [attachment({ mimeType: 'application/pdf', originalName: '需求文档.pdf' })];
    harness();
    await screen.findByText('需求文档.pdf');
    expect(
      screen.queryByRole('button', { name: /复制 需求文档.pdf 的正文引用/ }),
    ).not.toBeInTheDocument();
  });

  it('tells the operator the format when the clipboard is unavailable', async () => {
    writeText.mockReset().mockRejectedValue(new Error('denied'));
    Object.assign(navigator, { clipboard: { writeText } });
    harness();
    fireEvent.click(await screen.findByRole('button', { name: /复制 看板截图.png 的正文引用/ }));
    expect(await screen.findByText(/手动复制引用格式/)).toBeInTheDocument();
  });
});

it('confirms unlinking the current mount with its parent version instead of deleting an in-use file', async () => {
  vi.mocked(api.unlinkAttachmentReference).mockResolvedValue(undefined);
  harness();
  fireEvent.click(await screen.findByRole('button', { name: /移除 看板截图.png 的挂载/ }));
  expect(api.unlinkAttachmentReference).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '确认移除' }));
  await waitFor(() =>
    expect(api.unlinkAttachmentReference).toHaveBeenCalledWith(
      tenantId,
      projectId,
      items[0]?.referenceId,
      7,
    ),
  );
  expect(api.deleteAttachment).not.toHaveBeenCalled();
  await waitFor(() => expect(changed).toHaveBeenCalled());
});
it('blocks mounting and unlinking while the document is read-only', async () => {
  harness(true);
  expect(await screen.findByRole('button', { name: /移除 看板截图.png 的挂载/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: '上传附件' })).toBeDisabled();
});

it('excludes body resources from the independent attachment panel', async () => {
  items = [
    attachment({ referenceType: 'inline', originalName: '正文图片.png' }),
    attachment({ originalName: '独立附件.png' }),
  ];
  harness();
  expect(await screen.findByText('独立附件.png')).toBeInTheDocument();
  expect(screen.queryByText('正文图片.png')).not.toBeInTheDocument();
});
