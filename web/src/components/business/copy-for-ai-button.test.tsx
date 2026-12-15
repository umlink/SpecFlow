import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it('shows a check and copied label for three seconds after the latest successful click', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
  render(
    <CopyForAiButton
      reference={{ ...reference, type: 'requirement' }}
      intent="clarify"
      label="复制分析指令"
    />,
  );
  const button = screen.getByRole('button', { name: '复制分析指令' });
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
  expect(button).toHaveTextContent('复制分析指令');
  expect(button.querySelector('.lucide-sparkles')).toBeInTheDocument();
});

it.each([
  ['requirement', '生成测试用例', 'generate_cases'],
  ['test_case', '冒烟自测', 'smoke_test'],
] as const)(
  'limits the testing menu to the selected %s and its reference',
  async (type, name, intent) => {
    const user = userEvent.setup();
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const item = { ...reference, type };
    render(
      <CopyForAiButton reference={item} canExecute caseGenerationOnly={type === 'requirement'} />,
    );
    await user.click(screen.getByRole('button', { name: 'AI 助手' }));
    const action = await screen.findByRole('menuitem', { name });
    expect(screen.getAllByRole('menuitem')).toHaveLength(2);
    expect(screen.getByRole('menuitem', { name: '仅复制对象引用' })).toBeVisible();
    expect(copy).not.toHaveBeenCalled();
    await user.click(action);
    expect(copy).toHaveBeenCalledWith(buildAiWorkItemRequest(item, intent));
  },
);

it('does not copy until a choice and clears feedback when the object changes', async () => {
  const user = userEvent.setup();
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  const view = render(<CopyForAiButton reference={reference} canExecute />);
  await user.click(screen.getByRole('button', { name: 'AI 助手' }));
  expect(copy).not.toHaveBeenCalled();
  await user.click(await screen.findByRole('menuitem', { name: '执行开发' }));
  expect(await screen.findByRole('button', { name: '已复制' })).toBeVisible();
  expect(copy).toHaveBeenCalledWith(buildAiWorkItemRequest(reference, 'execute_task'));
  view.rerender(<CopyForAiButton reference={{ ...reference, id: 'other' }} canExecute />);
  expect(screen.getByRole('button', { name: 'AI 助手' })).toBeVisible();
});

it('offers manual copy of the selected action only for the same object', async () => {
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
  const view = render(<CopyForAiButton reference={reference} />);
  await user.click(screen.getByRole('button', { name: 'AI 助手' }));
  await user.click(await screen.findByRole('menuitem', { name: '仅复制对象引用' }));
  const input = await screen.findByRole('textbox', { name: 'AI 执行指令' });
  expect(input).toHaveValue(buildAiWorkItemRequest(reference, 'reference'));
  expect(input).toHaveAttribute('readonly');
  view.rerender(<CopyForAiButton reference={{ ...reference, id: 'other' }} />);
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
});

it.each([
  ['requirement', '自动开发整个需求', '分析需求'],
  ['task', '执行开发', '审查交付'],
  ['defect', '复现并修复', '审查修复质量'],
] as const)('keeps %s read-only without execution eligibility', async (type, action, available) => {
  const user = userEvent.setup();
  render(<CopyForAiButton reference={{ ...reference, type }} />);
  await user.click(screen.getByRole('button', { name: 'AI 助手' }));
  expect(await screen.findByRole('menuitem', { name: available })).toBeVisible();
  expect(screen.queryByRole('menuitem', { name: action })).not.toBeInTheDocument();
});

it('continues in-progress work without a second start action', async () => {
  const user = userEvent.setup();
  render(<CopyForAiButton reference={reference} canExecute continuing />);
  await user.click(screen.getByRole('button', { name: 'AI 助手' }));
  expect(await screen.findByRole('menuitem', { name: '继续开发' })).toBeVisible();
  expect(screen.queryByRole('menuitem', { name: '执行开发' })).not.toBeInTheDocument();
});
