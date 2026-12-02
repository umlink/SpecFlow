import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CopyForAiButton } from './copy-for-ai-button';
import type { AiWorkItemReference } from '@/lib/ai-work-item-reference';
import { buildAiWorkItemRequest } from '@/lib/ai-work-item-reference';

const reference: AiWorkItemReference = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  projectId: '00000000-0000-4000-8000-000000000010',
  type: 'task',
  id: '00000000-0000-4000-8000-000000000080',
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it('shows a check and copied label for three seconds after the latest successful click', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
  render(<CopyForAiButton reference={reference} successFeedback="button" />);
  const button = screen.getByRole('button', { name: '复制给 AI' });
  await act(async () => {
    fireEvent.click(button);
    await Promise.resolve();
  });
  expect(button).toHaveTextContent('已复制');
  expect(button.querySelector('.lucide-check')).toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  await act(() => vi.advanceTimersByTime(2000));
  await act(async () => {
    fireEvent.click(button);
    await Promise.resolve();
  });
  await act(() => vi.advanceTimersByTime(2999));
  expect(button).toHaveTextContent('已复制');
  await act(() => vi.advanceTimersByTime(1));
  expect(button).toHaveTextContent('复制给 AI');
  expect(button.querySelector('.lucide-sparkles')).toBeInTheDocument();
});
it('copies the request only on click and clears success when the object changes', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const view = render(<CopyForAiButton reference={reference} />);
  expect(writeText).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '复制给 AI' }));
  await screen.findByText('已复制，可粘贴到编码助手');
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining(reference.id));
  view.rerender(
    <CopyForAiButton reference={{ ...reference, id: '00000000-0000-4000-8000-000000000081' }} />,
  );
  expect(screen.queryByText('已复制，可粘贴到编码助手')).not.toBeInTheDocument();
});
it('provides the complete selectable request when the clipboard rejects and allows retry', async () => {
  const writeText = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  render(<CopyForAiButton reference={reference} />);
  fireEvent.click(screen.getByRole('button', { name: '复制给 AI' }));
  const input = await screen.findByRole('textbox', { name: 'AI 执行指令' });
  expect(input).toHaveValue(buildAiWorkItemRequest(reference));
  expect(screen.queryByText('已复制，可粘贴到编码助手')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: '复制给 AI' }));
  await screen.findByText('已复制，可粘贴到编码助手');
});
it('offers manual copy when the clipboard API is unavailable', async () => {
  vi.stubGlobal('navigator', {});
  render(<CopyForAiButton reference={reference} />);
  fireEvent.click(screen.getByRole('button', { name: '复制给 AI' }));
  expect(await screen.findByRole('textbox', { name: 'AI 执行指令' })).toHaveAttribute('readonly');
});
it('copies test cases to the REST test Skill with the exact scoped locator', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const selected = { ...reference, type: 'test_case' as const };
  render(<CopyForAiButton reference={selected} />);
  const button = screen.getByRole('button', { name: '复制给 AI' });
  expect(button).toBeEnabled();
  fireEvent.click(button);
  await screen.findByText('已复制，可粘贴到编码助手');
  expect(writeText).toHaveBeenCalledWith(buildAiWorkItemRequest(selected));
});
