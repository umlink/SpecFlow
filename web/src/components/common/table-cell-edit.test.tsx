import { expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TableCellEdit } from './table-cell-edit';
const props = {
  label: '修改优先级',
  value: 'P2',
  options: [
    { value: 'P1', label: 'P1' },
    { value: 'P2', label: 'P2' },
  ],
  disabled: false,
};
it('submits the selected field only on explicit save', async () => {
  const user = userEvent.setup(),
    onSave = vi.fn().mockResolvedValue(undefined);
  render(<TableCellEdit {...props} onSave={onSave} onRefresh={vi.fn()} />);
  await user.click(screen.getByRole('button', { name: props.label }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: props.label }));
  await user.click(await screen.findByRole('menuitemradio', { name: 'P1' }));
  expect(onSave).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith('P1'));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
it('retains failed input and requires an explicit read before editing again', async () => {
  const user = userEvent.setup(),
    onSave = vi.fn().mockRejectedValue(new Error('unknown')),
    onRefresh = vi.fn().mockResolvedValue(undefined);
  render(<TableCellEdit {...props} options={undefined} onSave={onSave} onRefresh={onRefresh} />);
  await user.click(screen.getByRole('button', { name: props.label }));
  await user.clear(screen.getByRole('textbox'));
  await user.type(screen.getByRole('textbox'), 'P0');
  await user.click(screen.getByRole('button', { name: '保存' }));
  expect(await screen.findByRole('alertdialog', { name: '操作未完成' })).toBeInTheDocument();
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: '知道了' }));
  expect(screen.getByRole('textbox')).toHaveValue('P0');
  expect(screen.getByRole('textbox')).toBeDisabled();
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: '刷新后重新编辑' }));
  await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
});
it('keeps readonly cells disabled', () => {
  render(<TableCellEdit {...props} disabled onSave={vi.fn()} onRefresh={vi.fn()} />);
  expect(screen.getByRole('button', { name: props.label })).toBeDisabled();
});
