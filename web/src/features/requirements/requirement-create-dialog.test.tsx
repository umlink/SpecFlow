import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import {
  failure,
  installServer,
  openCreate,
  recover,
  setIdentity,
  submit,
  uuid,
} from './requirement-create-dialog.test-support';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('unknown result freezes input and closing/reopening replays the original committed request', async () => {
  const server = installServer({ mode: 'network' });
  const { onCreated } = await openCreate();
  fireEvent.change(screen.getByLabelText('需求描述'), { target: { value: '完整原正文' } });
  submit();
  await screen.findByText('网络结果尚未确定，请手动恢复后再试。');
  await acknowledgeResult();
  expect(server.writes).toHaveLength(1);
  const beforeUnload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(beforeUnload);
  expect(beforeUnload.defaultPrevented).toBe(true);
  expect(screen.getByLabelText('需求描述')).toBeDisabled();
  expect(screen.getByLabelText('需求验收标准')).toBeDisabled();
  expect(screen.getByLabelText('负责人', { exact: true })).toBeDisabled();
  expect(screen.getByLabelText('所属迭代', { exact: true })).toBeDisabled();
  // Even a programmatic event cannot change the captured replay body.
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '不能回放这个标题' } });
  fireEvent.change(screen.getByLabelText('需求描述'), { target: { value: '不能回放这个正文' } });
  expect(screen.getByLabelText('标题')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '收起' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: '新建需求' }));
  if (screen.queryByRole('button', { name: '知道了' })) await acknowledgeResult();
  expect(screen.getByLabelText('标题')).toHaveValue('原始创建');
  recover();
  await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  expect(server.rows).toHaveLength(1);
  expect(server.writes[1]).toEqual(server.writes[0]);
  expect(server.writes[1]?.body).toMatchObject({
    title: '原始创建',
    descriptionMd: '完整原正文',
    documents: { descriptionMd: { version: 1, content: { type: 'doc' } } },
  });
});

it('success clears the navigation guard before onCreated and does not await cache reads', async () => {
  installServer();
  const { onCreated, router, client } = await openCreate({ navigateOnCreated: true });
  vi.spyOn(client, 'invalidateQueries').mockReturnValue(new Promise(() => undefined));
  submit();
  await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  await waitFor(() => expect(router.state.location.pathname).toBe('/created'));
  expect(screen.queryByText('放弃未保存的修改？')).not.toBeInTheDocument();
});

it.each(['500', 'invalid', 'malformed'] as const)(
  '%s after commit retains the original request and returns its original ID',
  async (mode) => {
    const server = installServer({ mode });
    const { onCreated } = await openCreate();
    submit();
    await screen.findByText('结果尚未确定，可能已创建');
    await acknowledgeResult();
    recover();
    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
    expect(server.rows).toHaveLength(1);
    expect(server.writes[1]).toEqual(server.writes[0]);
    expect(onCreated.mock.calls[0]?.[0]).toMatchObject({ id: uuid(4000) });
  },
);

it('initial 401 retains the existing one-refresh same-request replay', async () => {
  const server = installServer({ mode: '401' });
  const { onCreated } = await openCreate();
  submit();
  await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  expect(server.refresh).toHaveBeenCalledOnce();
  expect(server.writes).toHaveLength(2);
  expect(server.writes[1]).toEqual(server.writes[0]);
  expect(server.rows).toHaveLength(1);
});

it('same-identity initializing during 401 refresh preserves the successful create callback', async () => {
  let release = () => {};
  const refreshGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const server = installServer({ mode: '401', refreshGate });
  const { onCreated } = await openCreate();
  submit();
  await waitFor(() => expect(server.refresh).toHaveBeenCalledOnce());
  await act(async () => {
    await Promise.resolve();
  });
  const duringRefresh = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(duringRefresh);
  expect(duringRefresh.defaultPrevented).toBe(true);
  expect(screen.getByLabelText('标题')).toBeDisabled();
  expect(screen.getByRole('button', { name: '提交中…' })).toBeDisabled();
  expect(server.writes).toHaveLength(1);
  await act(async () => {
    release();
    await refreshGate;
  });
  await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  expect(server.writes).toHaveLength(2);
  expect(server.writes[1]).toEqual(server.writes[0]);
  expect(server.rows).toHaveLength(1);
});

it('a final 401 delegates session expiry and cannot replay a prior user operation as another user', async () => {
  const server = installServer({ rejectWrite: () => failure(401, 1002, '认证过期') });
  const original = await openCreate();
  submit();
  await waitFor(() => expect(server.expired).toHaveBeenCalledOnce());
  expect(server.refresh).toHaveBeenCalledOnce();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(original.onCreated).not.toHaveBeenCalled();
  expect(server.writes).toHaveLength(2);
  expect(server.writes[1]).toEqual(server.writes[0]);
  original.view.unmount();
  setIdentity(uuid(99997));
  await openCreate({ fill: false });
  expect(screen.getByLabelText('标题')).toHaveValue('');
  expect(screen.getByLabelText('标题')).not.toBeDisabled();
  expect(server.writes).toHaveLength(2);
});

it('a validation rejection without prior uncertainty unlocks corrected input as a new operation', async () => {
  const server = installServer({
    rejectWrite: (n) => (n === 1 ? failure(400, 1005, '标题不合规则') : undefined),
  });
  const { onCreated } = await openCreate();
  submit();
  await screen.findByText('标题不合规则');
  await acknowledgeResult();
  expect(screen.getByLabelText('标题')).not.toBeDisabled();
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '修正标题' } });
  submit();
  await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  expect(server.writes[1]?.key).not.toBe(server.writes[0]?.key);
  expect(server.rows).toHaveLength(1);
});

it('a business 409 after uncertainty never clears the first identity or unlocks inputs', async () => {
  const server = installServer({
    mode: 'network',
    rejectWrite: (n) => (n === 2 ? failure(409, 1008, '状态冲突') : undefined),
  });
  const { onCreated } = await openCreate();
  submit();
  await screen.findByText('结果尚未确定，可能已创建');
  await acknowledgeResult();
  recover();
  await screen.findByText('状态冲突');
  await acknowledgeResult();
  expect(screen.getByLabelText('标题')).toBeDisabled();
  recover();
  await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  expect(server.writes[2]).toEqual(server.writes[0]);
  expect(server.rows).toHaveLength(1);
});

it.each([
  [409, 1009],
  [403, 1003],
  [404, 1004],
])('unknown followed by %s/%s stops replay for manual verification', async (status, code) => {
  const server = installServer({
    mode: 'network',
    rejectWrite: (n) => (n === 2 ? failure(status, code, '需要核验') : undefined),
  });
  await openCreate();
  submit();
  await screen.findByText('结果尚未确定，可能已创建');
  await acknowledgeResult();
  recover();
  await screen.findByText('需要核验');
  await acknowledgeResult();
  expect(screen.getByRole('button', { name: '重试原请求/找回结果' })).toBeDisabled();
  expect(screen.getByLabelText('标题')).toBeDisabled();
  recover();
  expect(server.writes).toHaveLength(2);
});

it('SPA remount restores only its user/tenant/project and success clears no other scope', async () => {
  const server = installServer({ mode: 'network' });
  const original = await openCreate();
  fireEvent.change(screen.getByLabelText('需求描述'), { target: { value: '恢复前的正文' } });
  fireEvent.change(screen.getByLabelText('需求验收标准'), {
    target: { value: '恢复前的验收标准' },
  });
  submit();
  await screen.findByText('结果尚未确定，可能已创建');
  await acknowledgeResult();
  original.view.unmount();
  const anotherProject = await openCreate({ project: uuid(42), fill: false });
  expect(screen.getByLabelText('标题')).not.toBeDisabled();
  expect(screen.getByLabelText('标题')).toHaveValue('');
  anotherProject.view.unmount();
  setIdentity(uuid(99999));
  const anotherUser = await openCreate({ fill: false });
  expect(screen.getByLabelText('标题')).not.toBeDisabled();
  anotherUser.view.unmount();
  setIdentity(server.userId, uuid(43));
  const anotherTenant = await openCreate({ tenant: uuid(43), fill: false });
  expect(screen.getByLabelText('标题')).not.toBeDisabled();
  anotherTenant.view.unmount();
  setIdentity(server.userId);
  const restored = await openCreate({ fill: false });
  await acknowledgeResult();
  expect(screen.getByLabelText('标题')).toBeDisabled();
  expect(screen.getByLabelText('标题')).toHaveValue('原始创建');
  recover();
  await waitFor(() => expect(restored.onCreated).toHaveBeenCalledOnce());
  expect(server.rows).toHaveLength(1);
  expect(server.writes[1]).toEqual(server.writes[0]);
  fireEvent.click(screen.getByRole('button', { name: '新建需求' }));
  expect(screen.getByLabelText('标题')).toHaveValue('');
  expect(screen.getByLabelText('需求描述')).toHaveValue('');
  expect(screen.getByLabelText('需求验收标准')).toHaveValue('');
  expect(screen.getByLabelText('标题')).not.toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: '新建需求' }));
  expect(screen.getByLabelText('标题')).toHaveValue('');
});

it('after seven days remount keeps the record but cannot blindly replay', async () => {
  const server = installServer({ mode: 'network' });
  const original = await openCreate();
  const started = Date.now();
  submit();
  await screen.findByText('结果尚未确定，可能已创建');
  await acknowledgeResult();
  original.view.unmount();
  vi.spyOn(Date, 'now').mockReturnValue(started + 7 * 24 * 60 * 60 * 1000 + 1000);
  await openCreate({ fill: false });
  expect(screen.getByText(/原请求已超过7天/)).toBeInTheDocument();
  await acknowledgeResult();
  expect(screen.getByRole('button', { name: '重试原请求/找回结果' })).toBeDisabled();
  recover();
  expect(server.writes).toHaveLength(1);
});

it('route leave confirmation preserves a collapsed unknown operation across list remount', async () => {
  const server = installServer({ mode: 'network' });
  const { router, onCreated } = await openCreate();
  submit();
  await screen.findByText('结果尚未确定，可能已创建');
  await acknowledgeResult();
  fireEvent.click(screen.getByRole('button', { name: '收起' }));
  await act(async () => {
    await router.navigate('/away');
  });
  expect(await screen.findByText(/新建结果可能尚未确定/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '放弃并离开' }));
  await screen.findByText('其他页面');
  await act(async () => {
    await router.navigate('/');
  });
  fireEvent.click(screen.getByRole('button', { name: '新建需求' }));
  if (screen.queryByRole('button', { name: '知道了' })) await acknowledgeResult();
  expect(screen.getByLabelText('标题')).toHaveValue('原始创建');
  recover();
  await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  expect(server.rows).toHaveLength(1);
});

it('a late success under a different user cannot clear or write the prior record', async () => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const server = installServer({
    gate,
    rejectWrite: (n) => (n === 2 ? failure(400, 1005, '回放校验拒绝') : undefined),
  });
  const original = await openCreate();
  submit();
  await waitFor(() => expect(server.writes).toHaveLength(1));
  original.view.unmount();
  setIdentity(uuid(99998));
  await act(async () => {
    release();
    await gate;
  });
  expect(original.onCreated).not.toHaveBeenCalled();
  setIdentity(server.userId);
  const restored = await openCreate({ fill: false });
  await acknowledgeResult();
  expect(screen.getByLabelText('标题')).toBeDisabled();
  recover();
  await screen.findByText('回放校验拒绝');
  await acknowledgeResult();
  expect(screen.getByLabelText('标题')).toBeDisabled();
  recover();
  await waitFor(() => expect(restored.onCreated).toHaveBeenCalledOnce());
  expect(server.rows).toHaveLength(1);
});

async function acknowledgeResult() {
  const dialog = await screen.findByRole('alertdialog');
  expect(dialog).toHaveAttribute(
    'data-feedback-type',
    dialog.textContent?.includes('结果尚未确定') ? 'warning' : 'error',
  );
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
}

it('keeps a dirty draft until the user explicitly discards it', async () => {
  installServer({ mode: 'network' });
  await openCreate();
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  fireEvent.click(await screen.findByRole('button', { name: '继续编辑' }));
  expect(screen.getByLabelText('标题')).toHaveValue('原始创建');
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  fireEvent.click(await screen.findByRole('button', { name: '放弃并关闭' }));
  fireEvent.click(await screen.findByRole('button', { name: '新建需求' }));
  expect(screen.getByLabelText('标题')).toHaveValue('');
});
