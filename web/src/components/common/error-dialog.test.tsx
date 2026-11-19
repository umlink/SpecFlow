import { expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FeedbackDialog, type FeedbackType } from './error-dialog';

it.each<[FeedbackType, string]>([
  ['info', '提示'],
  ['success', '操作成功'],
  ['warning', '请注意'],
  ['error', '操作未完成'],
])('uses an AlertDialog with %s semantics', async (type, title) => {
  render(<FeedbackDialog message="接口交互反馈" type={type} />);
  const dialog = await screen.findByRole('alertdialog', { name: title });
  expect(dialog).toHaveAttribute('data-feedback-type', type);
  expect(dialog).toHaveTextContent('接口交互反馈');
  await userEvent.click(screen.getByRole('button', { name: '知道了' }));
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
});

it('dismisses a response without clearing it and opens only for a new event', async () => {
  const first = new Error('读取失败');
  const { rerender } = render(<FeedbackDialog message={<p>读取失败</p>} eventKey={first} />);
  await userEvent.click(screen.getByRole('button', { name: '知道了' }));
  rerender(<FeedbackDialog message={<p>读取失败</p>} eventKey={first} />);
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  rerender(<FeedbackDialog message={<p>读取失败</p>} eventKey={new Error('读取失败')} />);
  expect(screen.getByRole('alertdialog')).toHaveTextContent('读取失败');
});

it('can show the same message again after its source is cleared', async () => {
  const { rerender } = render(<FeedbackDialog message="保存失败" />);
  await userEvent.click(screen.getByRole('button', { name: '知道了' }));
  rerender(<FeedbackDialog message={null} />);
  rerender(<FeedbackDialog message="保存失败" />);
  expect(screen.getByRole('alertdialog')).toHaveTextContent('保存失败');
});

it('requires an explicit confirmation and keeps cancellation separate', async () => {
  const confirm = vi.fn();
  const cancel = vi.fn();
  render(
    <FeedbackDialog
      type="confirm"
      message="永久删除此记录？"
      onConfirm={confirm}
      onClose={cancel}
      confirmLabel="确认删除"
      destructive
    />,
  );
  const dialog = screen.getByRole('alertdialog', { name: '请确认操作' });
  expect(dialog).toHaveAttribute('data-feedback-type', 'confirm');
  await waitFor(() => expect(screen.getByRole('button', { name: '取消' })).toHaveFocus());
  expect(confirm).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(cancel).toHaveBeenCalledOnce();
  expect(confirm).not.toHaveBeenCalled();
});

it('does not auto-close, confirm or dismiss a pending confirmation', async () => {
  const confirm = vi.fn();
  const cancel = vi.fn();
  const { rerender } = render(
    <FeedbackDialog
      type="confirm"
      message="确认继续？"
      onConfirm={confirm}
      onClose={cancel}
      pending
    />,
  );
  expect(screen.getByRole('button', { name: '取消' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '确认' })).toBeDisabled();
  await userEvent.keyboard('{Escape}');
  expect(cancel).not.toHaveBeenCalled();
  rerender(
    <FeedbackDialog type="confirm" message="确认继续？" onConfirm={confirm} onClose={cancel} />,
  );
  await userEvent.click(screen.getByRole('button', { name: '确认' }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
});
