import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { DndContextProps } from '@dnd-kit/core';
import { MemoryRouter } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import { TaskBoard } from './task-board';
import {
  taskSummary,
  taskDetailFixture,
  tenantA,
  projectA,
  taskA,
} from './task-fixtures.test-support';
import type { TaskSummary } from './schemas';
import type { TaskFilters } from './api';
vi.mock('./api');
const dndHandlers = vi.hoisted(() => ({ current: null as DndContextProps | null }));
vi.mock('@dnd-kit/core', async (importOriginal) => {
  const original = await importOriginal<typeof import('@dnd-kit/core')>();
  return {
    ...original,
    DndContext: (props: DndContextProps) => {
      dndHandlers.current = props;
      return <original.DndContext {...props} />;
    },
  };
});
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 198,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * 198,
        size: 198,
      })),
    measureElement: () => undefined,
  }),
}));
let archived = false;
vi.mock('@/features/projects', async (original) => ({
  ...(await original<typeof import('@/features/projects')>()),
  projectQuery: () => ({
    queryKey: ['project-test'],
    queryFn: () => Promise.resolve({ status: archived ? 'archived' : 'active' }),
  }),
}));
let rows: TaskSummary[];
beforeEach(() => {
  vi.resetAllMocks();
  archived = false;
  rows = [taskSummary({ title: '初始任务', iterationId: null })];
  vi.mocked(api.listTasks).mockImplementation((_t, _p, filters) =>
    Promise.resolve({
      items: rows.filter((row) => row.status === filters.status),
      total: rows.filter((row) => row.status === filters.status).length,
      pageInfo: { hasMore: false, nextCursor: null },
    }),
  );
  vi.mocked(api.transitionTask).mockImplementation((_t, _p, id, to, _v, options) => {
    rows = rows.map((r) => (r.id === id ? { ...r, status: to, version: r.version + 1 } : r));
    return Promise.resolve(
      taskDetailFixture({ ...rows[0], blockedReason: options.blockedReason ?? null }),
    );
  });
});
function harness(filters: TaskFilters = {}, onSelectTask = vi.fn()) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      <MemoryRouter>
        <TaskBoard
          tenantId={tenantA}
          projectId={projectA}
          filters={filters}
          iterationNames={new Map()}
          iterationStates={new Map()}
          selectedTaskId={null}
          onSelectTask={onSelectTask}
          onShowList={vi.fn()}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
async function menu(item = '初始任务') {
  await waitFor(() =>
    expect(screen.getByRole('button', { name: `任务操作 ${item}` })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole('button', { name: `任务操作 ${item}` }));
}
function dropInProgress(task: TaskSummary) {
  const active = {
    id: task.id,
    data: { current: { task } },
    rect: { current: { initial: null, translated: null } },
  };
  const target = document.querySelector('[data-board-column="in_progress"]');
  if (!target || !dndHandlers.current?.onDragStart || !dndHandlers.current.onDragEnd)
    throw new Error('Board drag handlers are not available');
  act(() =>
    dndHandlers.current?.onDragStart?.({ active, activatorEvent: new Event('pointerdown') }),
  );
  act(() =>
    dndHandlers.current?.onDragEnd?.({
      active,
      activatorEvent: new Event('pointerup'),
      collisions: null,
      delta: { x: 0, y: 0 },
      over: {
        id: 'in_progress',
        rect: target.getBoundingClientRect(),
        disabled: false,
        data: { current: undefined },
      },
    }),
  );
}
it('drops immediately and retains the confirmed card while the destination refresh is pending', async () => {
  let finishWrite = () => {};
  const write = new Promise<void>((resolve) => {
    finishWrite = resolve;
  });
  let finishRead = () => {};
  const followUpRead = new Promise<void>((resolve) => {
    finishRead = resolve;
  });
  let committed = false;
  vi.mocked(api.transitionTask).mockImplementationOnce(async () => {
    await write;
    rows = rows.map((row) => ({ ...row, status: 'in_progress', version: 1 }));
    committed = true;
    return taskDetailFixture(rows[0]);
  });
  vi.mocked(api.listTasks).mockImplementation(async (_t, _p, filters) => {
    if (committed && filters.status === 'in_progress') await followUpRead;
    const items = rows.filter((row) => row.status === filters.status);
    return { items, total: items.length, pageInfo: { hasMore: false, nextCursor: null } };
  });
  harness();
  await screen.findByRole('button', { name: '打开任务 初始任务' });
  const source = within(screen.getByRole('region', { name: '待办列' }));
  const target = within(screen.getByRole('region', { name: '进行中列' }));
  const task = rows[0];
  if (!task) throw new Error('Missing test task');
  dropInProgress(task);
  expect(source.queryByRole('button', { name: '打开任务 初始任务' })).not.toBeInTheDocument();
  expect(target.getByRole('button', { name: '打开任务 初始任务' })).toBeInTheDocument();
  expect(target.getByLabelText('进行中总数')).toHaveTextContent(/^1$/);
  expect(source.getByLabelText('待办总数')).toHaveTextContent(/^0$/);
  expect(target.getByRole('button', { name: '任务操作 初始任务' })).toBeDisabled();
  await act(() => {
    finishWrite();
    return write;
  });
  await waitFor(() =>
    expect(target.getByRole('button', { name: '任务操作 初始任务' })).toBeEnabled(),
  );
  expect(target.getAllByRole('button', { name: '打开任务 初始任务' })).toHaveLength(1);
  expect(target.getByLabelText('进行中总数')).toHaveTextContent(/^1$/);
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  await act(() => {
    finishRead();
    return followUpRead;
  });
  expect(target.getAllByRole('button', { name: '打开任务 初始任务' })).toHaveLength(1);
});
it('rolls back a rejected drop before the recovery read settles', async () => {
  let failWrite: (error: Error) => void = () => {};
  let rejected = false;
  const write = new Promise<never>((_resolve, reject) => {
    failWrite = reject;
  });
  vi.mocked(api.transitionTask).mockReturnValueOnce(write);
  vi.mocked(api.listTasks).mockImplementation((_t, _p, filters) => {
    if (rejected) return new Promise(() => {});
    const items = rows.filter((row) => row.status === filters.status);
    return Promise.resolve({
      items,
      total: items.length,
      pageInfo: { hasMore: false, nextCursor: null },
    });
  });
  harness();
  await screen.findByRole('button', { name: '打开任务 初始任务' });
  const source = screen.getByRole('region', { name: '待办列' });
  const target = screen.getByRole('region', { name: '进行中列' });
  const task = rows[0];
  if (!task) throw new Error('Missing test task');
  dropInProgress(task);
  expect(target.querySelector('[data-task-card]')).toBeInTheDocument();
  rejected = true;
  await act(() => {
    failWrite(new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'stale'));
    return write.catch(() => undefined);
  });
  expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
  expect(source.querySelector('[data-task-card]')).toBeInTheDocument();
  expect(target.querySelector('[data-task-card]')).not.toBeInTheDocument();
  expect(api.transitionTask).toHaveBeenCalledOnce();
});
it('requests each state independently with shared filters and opens the existing detail', async () => {
  const open = vi.fn();
  harness({ priority: 'P1', labelId: 'label', unassigned: true, unplanned: true }, open);
  await screen.findByRole('button', { name: '打开任务 初始任务' });
  expect(api.listTasks).toHaveBeenCalledTimes(4);
  for (const status of ['todo', 'in_progress', 'blocked', 'done'])
    expect(api.listTasks).toHaveBeenCalledWith(
      tenantA,
      projectA,
      { priority: 'P1', labelId: 'label', unassigned: true, unplanned: true, status },
      null,
      30,
      expect.any(AbortSignal),
    );
  fireEvent.click(screen.getByRole('button', { name: '打开任务 初始任务' }));
  expect(open).toHaveBeenCalledWith(taskA);
});
it('requires a blocked reason and writes the original version exactly once', async () => {
  harness();
  await menu();
  fireEvent.click(screen.getByRole('menuitem', { name: '移到阻塞…' }));
  fireEvent.click(screen.getByRole('button', { name: '确认阻塞' }));
  await screen.findByText('进入阻塞必须填写原因。');
  expect(api.transitionTask).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('阻塞原因'), { target: { value: ' 等待接口 ' } });
  fireEvent.click(screen.getByRole('button', { name: '确认阻塞' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  const call = vi.mocked(api.transitionTask).mock.calls[0];
  expect(call?.slice(0, 5)).toEqual([tenantA, projectA, taskA, 'blocked', 0]);
  expect(call?.[5].blockedReason).toBe('等待接口');
  expect(call?.[5].idempotencyKey).toBeTypeOf('string');
  expect(
    within(screen.getByRole('region', { name: '阻塞列' })).getByRole('button', {
      name: '打开任务 初始任务',
    }),
  ).toBeInTheDocument();
});
it('preserves blocked input on conflicts and only uses a new version after explicit reload', async () => {
  vi.mocked(api.transitionTask).mockRejectedValueOnce(
    new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'stale'),
  );
  vi.mocked(api.getTask).mockResolvedValue(taskDetailFixture({ title: '初始任务', version: 2 }));
  harness();
  await menu();
  fireEvent.click(screen.getByRole('menuitem', { name: '移到阻塞…' }));
  fireEvent.change(screen.getByLabelText('阻塞原因'), { target: { value: '保留我的原因' } });
  fireEvent.click(screen.getByRole('button', { name: '确认阻塞' }));
  await screen.findByText(/任务已被他人更新/);
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  expect(screen.getByLabelText('阻塞原因')).toHaveValue('保留我的原因');
  expect(api.transitionTask).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '加载最新任务' }));
  await screen.findByText(/已加载最新任务/);
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  fireEvent.click(screen.getByRole('button', { name: '确认阻塞' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(vi.mocked(api.transitionTask).mock.calls.map((c) => c[4])).toEqual([0, 2]);
  expect(vi.mocked(api.transitionTask).mock.calls[1]?.[5].blockedReason).toBe('保留我的原因');
});
it('asks before cancellation and removes the task only after a successful commit', async () => {
  vi.mocked(api.cancelTask).mockImplementation(() => {
    rows = [];
    return Promise.resolve(taskDetailFixture({ status: 'cancelled' }));
  });
  harness();
  await menu();
  fireEvent.click(screen.getByRole('menuitem', { name: '取消任务…' }));
  await screen.findByText(/取消后保留工时和历史/);
  expect(api.cancelTask).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '确认取消' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.queryByRole('button', { name: '打开任务 初始任务' })).not.toBeInTheDocument();
});
it('keeps terminal cards non-draggable and offers only explicit reopening', async () => {
  rows = [taskSummary({ title: '已完成任务', status: 'done', iterationId: null })];
  vi.mocked(api.reopenTask).mockImplementation(() => {
    rows = rows.map((r) => ({ ...r, status: 'todo' }));
    return Promise.resolve(taskDetailFixture());
  });
  harness();
  await menu('已完成任务');
  expect(screen.queryByRole('button', { name: '拖动任务 已完成任务' })).not.toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: '移到进行中' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('menuitem', { name: '重开到待办…' }));
  await screen.findByText(/重开后迭代：未排入迭代/);
  expect(api.reopenTask).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '确认重开' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
it('never repeats an uncertain write and unlocks only after explicit state lookup', async () => {
  vi.mocked(api.transitionTask).mockRejectedValue(new TypeError('connection lost'));
  vi.mocked(api.getTask).mockResolvedValue(taskDetailFixture({ status: 'in_progress' }));
  harness();
  await menu();
  fireEvent.click(screen.getByRole('menuitem', { name: '移到进行中' }));
  await screen.findByText(/提交结果暂时未知/);
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  expect(screen.getByRole('button', { name: '确认更新' })).toBeDisabled();
  expect(api.transitionTask).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '回查任务状态' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(api.transitionTask).toHaveBeenCalledTimes(1);
});
it('keeps archived content visible but disables all state changes', async () => {
  archived = true;
  harness();
  await screen.findByRole('button', { name: '打开任务 初始任务' });
  await screen.findByRole('button', { name: '打开任务 初始任务' });
  expect(screen.getByRole('button', { name: '拖动任务 初始任务' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '任务操作 初始任务' })).toBeDisabled();
});
it('keeps earlier pages on a next-page failure and retries only that column cursor', async () => {
  let failed = false;
  vi.mocked(api.listTasks).mockImplementation((_t, _p, filter, cursor) => {
    if (filter.status !== 'todo')
      return Promise.resolve({
        items: [],
        total: 0,
        pageInfo: { hasMore: false, nextCursor: null },
      });
    if (cursor === 'next' && !failed) {
      failed = true;
      return Promise.reject(new ApiError(400, 1005, 'invalid cursor'));
    }
    return Promise.resolve({
      items: [
        taskSummary({
          title: cursor ? '第二页任务' : '第一页任务',
          id: cursor ? '00000000-0000-4000-8000-000000000081' : taskA,
        }),
      ],
      total: 2,
      pageInfo: { hasMore: !cursor, nextCursor: cursor ? null : 'next' },
    });
  });
  harness();
  await screen.findByRole('button', { name: '打开任务 第一页任务' });
  fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
  await screen.findByRole('alertdialog');
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  expect(screen.getByRole('button', { name: '打开任务 第一页任务' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '重试加载更多' }));
  await screen.findByRole('button', { name: '打开任务 第二页任务' });
});
it('routes cancelled filtering to the list without downloading an extra board column', async () => {
  harness({ status: 'cancelled' });
  await screen.findByText('已取消任务在列表中查看');
  expect(api.listTasks).not.toHaveBeenCalled();
});

it('evicts old column pages after ten and reloads them explicitly from the beginning', async () => {
  vi.mocked(api.listTasks).mockImplementation((_t, _p, filter, cursor) => {
    const page = Number(cursor ?? 0);
    if (filter.status !== 'todo')
      return Promise.resolve({
        items: [],
        total: 0,
        pageInfo: { hasMore: false, nextCursor: null },
      });
    return Promise.resolve({
      items: [
        taskSummary({
          id: `00000000-0000-4000-8000-${String(page + 200).padStart(12, '0')}`,
          title: `页面 ${page}`,
        }),
      ],
      total: 20,
      pageInfo: { hasMore: true, nextCursor: String(page + 1) },
    });
  });
  harness();
  await screen.findByRole('button', { name: '打开任务 页面 0' });
  for (let page = 1; page <= 10; page++) {
    fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
    await screen.findByRole('button', { name: `打开任务 页面 ${page}` });
  }
  expect(screen.queryByRole('button', { name: '打开任务 页面 0' })).not.toBeInTheDocument();
  expect(
    within(screen.getByRole('region', { name: '待办列' })).getAllByRole('button', {
      name: /打开任务 页面/,
    }),
  ).toHaveLength(10);
  fireEvent.click(screen.getByRole('button', { name: '返回首批任务' }));
  await screen.findByRole('button', { name: '打开任务 页面 0' });
});
