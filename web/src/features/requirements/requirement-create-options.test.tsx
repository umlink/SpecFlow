import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { installServer, openCreate, submit, uuid } from './requirement-create-dialog.test-support';
afterEach(() => vi.unstubAllGlobals());

it('candidate failure exposes retry and cleared assignments submit null', async () => {
  const server = installServer({ members: 1, trailingOpen: true, readFailure: true });
  const { onCreated } = await openCreate();
  fireEvent.click(screen.getByLabelText('负责人', { exact: true }));
  await screen.findByText('搜索失败，请重试');
  expect(screen.queryByText('没有匹配结果')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  fireEvent.click(await screen.findByRole('option', { name: '成员1' }));
  fireEvent.click(screen.getByLabelText('负责人', { exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: '清空' }));
  fireEvent.click(screen.getByLabelText('所属迭代', { exact: true }));
  fireEvent.click(await screen.findByRole('option', { name: '迭代1' }));
  fireEvent.click(screen.getByLabelText('所属迭代', { exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: '清空' }));
  submit();
  await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  expect(server.writes[0]?.body).toMatchObject({ assigneeId: null, iterationId: null });
});

it('member beyond the old first 100 can be searched and submitted', async () => {
  const server = installServer({ members: 101 });
  const { onCreated } = await openCreate();
  fireEvent.click(screen.getByLabelText('负责人', { exact: true }));
  fireEvent.change(await screen.findByPlaceholderText('搜索负责人姓名'), {
    target: { value: '成员101' },
  });
  fireEvent.click(await screen.findByRole('option', { name: '成员101' }));
  submit();
  await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  expect(server.writes[0]?.body.assigneeId).toBe(uuid(2100));
});

it('iteration after 100 published rows is searchable while published remains disabled', async () => {
  const server = installServer({ published: 100, trailingOpen: true });
  const { onCreated } = await openCreate();
  fireEvent.click(screen.getByLabelText('所属迭代', { exact: true }));
  const search = await screen.findByPlaceholderText('搜索迭代名称或编号');
  expect(await screen.findByRole('option', { name: '迭代1' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  fireEvent.change(search, { target: { value: '迭代101' } });
  fireEvent.click(await screen.findByRole('option', { name: '迭代101' }));
  submit();
  await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  expect(server.writes[0]?.body.iterationId).toBe(uuid(3100));
});
