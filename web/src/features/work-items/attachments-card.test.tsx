import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as api from './api';
import { DocumentAttachmentsCard } from './attachments-card';
import { attachmentSchema } from './schemas';

vi.mock('./api');
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => 40 + count * 44,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        size: 44,
        start: 40 + index * 44,
        end: 40 + (index + 1) * 44,
      })),
  }),
}));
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
const listRead = vi.fn(() => Promise.resolve({ items }));
vi.mock('./queries', () => ({
  documentKeys: { attachments: () => ['attachments'] },
  documentAttachmentsQuery: () => ({
    queryKey: ['attachments'],
    queryFn: () => listRead(),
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
  listRead.mockReset().mockImplementation(() => Promise.resolve({ items }));
  vi.mocked(api.uploadAttachment).mockReset();
  changed.mockReset().mockResolvedValue(undefined);
  attach.mockReset().mockResolvedValue(undefined);
  writeText.mockReset().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
});

it('blocks upload after an attachment read failure and offers a read-only retry', async () => {
  listRead.mockRejectedValue(new Error('list unavailable'));
  harness();
  expect(await screen.findByText('附件加载失败')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  expect(screen.queryByText('还没有附件')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '上传附件' })).toBeDisabled();
  await act(async () => {
    fireEvent.change(screen.getByLabelText('选择要上传的文件'), {
      target: { files: [new File(['1'], 'new.png')] },
    });
    await Promise.resolve();
  });
  expect(api.uploadAttachment).not.toHaveBeenCalled();
  expect(attach).not.toHaveBeenCalled();
  listRead.mockImplementation(() => Promise.resolve({ items }));
  fireEvent.click(screen.getByRole('button', { name: '重新加载附件' }));
  expect(await screen.findByText('看板截图.png')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '上传附件' })).toBeEnabled();
});

it('blocks the file input while the first attachment list is pending', async () => {
  listRead.mockReturnValue(new Promise(() => {}));
  harness();
  expect(await screen.findByRole('table', { name: '附件列表' })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  expect(screen.getByRole('button', { name: '上传附件' })).toBeDisabled();
  await act(async () => {
    fireEvent.change(screen.getByLabelText('选择要上传的文件'), {
      target: { files: [new File(['1'], 'new.png')] },
    });
    await Promise.resolve();
  });
  expect(api.uploadAttachment).not.toHaveBeenCalled();
  expect(attach).not.toHaveBeenCalled();
});

it('rereads the complete mount set before uploading rather than using the rendered snapshot', async () => {
  const extra = attachment({
    id: '01a18000-0000-7000-8000-0000000000a4',
    referenceId: '01a18000-0000-7000-8000-0000000000b4',
  });
  const added = attachmentSchema.parse(attachment({ id: '01a18000-0000-7000-8000-0000000000a2' }));
  vi.mocked(api.uploadAttachment).mockResolvedValue(added);
  harness();
  await screen.findByText('看板截图.png');
  listRead.mockResolvedValue({ items: [attachment(), extra] });
  fireEvent.change(screen.getByLabelText('选择要上传的文件'), {
    target: { files: [new File(['1'], 'new.png')] },
  });
  await waitFor(() => expect(attach).toHaveBeenCalledWith([attachment().id, extra.id, added.id]));
});

it('stops before upload if the fresh complete list cannot be read', async () => {
  harness();
  await screen.findByText('看板截图.png');
  listRead.mockRejectedValue(new Error('fresh list unavailable'));
  fireEvent.change(screen.getByLabelText('选择要上传的文件'), {
    target: { files: [new File(['1'], 'new.png')] },
  });
  expect(await screen.findByText('附件加载失败')).toBeInTheDocument();
  expect(api.uploadAttachment).not.toHaveBeenCalled();
  expect(attach).not.toHaveBeenCalled();
  expect(screen.getByText('看板截图.png')).toBeInTheDocument();
});

it('allows the first upload after a successful empty list read', async () => {
  items = [];
  const added = attachmentSchema.parse(attachment());
  vi.mocked(api.uploadAttachment).mockResolvedValue(added);
  harness();
  await screen.findByText('还没有附件');
  fireEvent.change(screen.getByLabelText('选择要上传的文件'), {
    target: { files: [new File(['1'], 'first.png')] },
  });
  await waitFor(() => expect(attach).toHaveBeenCalledWith([added.id]));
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
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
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
  const table = within(screen.getByRole('table', { name: '附件列表' }));
  expect(await table.findByText('独立附件.png')).toBeInTheDocument();
  expect(screen.queryByText('正文图片.png')).not.toBeInTheDocument();
  expect(table.queryByText('普通附件')).not.toBeInTheDocument();
});
