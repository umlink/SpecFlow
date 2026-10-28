import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import {
  CalendarDays,
  Columns3,
  List,
  MessageSquare,
  Plus,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, EmptyFilter, Modal, PageHeading, StatusBadge } from '../preview-components';
import { statuses } from '../preview-data';
import type { PreviewTask, TaskStatus } from '../preview-data';

const taskSchema = z.object({
  title: z.string().trim().min(2, '请填写至少 2 个字的任务名称').max(80, '名称最多 80 字'),
  description: z.string().trim().min(5, '请补充至少 5 个字的任务说明'),
  owner: z.enum(['林沐', '陈晨', '周然']),
  priority: z.enum(['P1', 'P2', 'P3']),
  due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '请选择截止日期'),
});
type TaskFormValues = z.infer<typeof taskSchema>;

function NewTask({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (values: TaskFormValues) => void;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<TaskFormValues>({
    resolver: zodResolver(taskSchema),
    defaultValues: { title: '', description: '', owner: '林沐', priority: 'P2', due: '2026-10-30' },
  });
  return (
    <Modal title="新建任务" subtitle="AIFlow 研发平台 / 迭代 04" onClose={onClose}>
      <form
        className="pv-form"
        onSubmit={(event) => {
          void handleSubmit(onCreate)(event);
        }}
        noValidate
      >
        <label htmlFor="task-title">任务名称</label>
        <input
          id="task-title"
          {...register('title')}
          placeholder="简洁描述要完成的工作"
          aria-invalid={Boolean(errors.title)}
          aria-describedby={errors.title ? 'task-title-error' : undefined}
        />
        {errors.title && (
          <p id="task-title-error" className="pv-field-error">
            {errors.title.message}
          </p>
        )}
        <label htmlFor="task-description">任务说明</label>
        <textarea
          id="task-description"
          rows={4}
          {...register('description')}
          placeholder="工作范围与交付要求"
          aria-invalid={Boolean(errors.description)}
          aria-describedby={errors.description ? 'task-description-error' : undefined}
        />
        {errors.description && (
          <p id="task-description-error" className="pv-field-error">
            {errors.description.message}
          </p>
        )}
        <div className="pv-form-columns">
          <div>
            <label htmlFor="task-owner">负责人</label>
            <select id="task-owner" {...register('owner')}>
              <option>林沐</option>
              <option>陈晨</option>
              <option>周然</option>
            </select>
          </div>
          <div>
            <label htmlFor="task-priority">优先级</label>
            <select id="task-priority" {...register('priority')}>
              <option>P1</option>
              <option>P2</option>
              <option>P3</option>
            </select>
          </div>
        </div>
        <label htmlFor="task-due">截止日期</label>
        <input
          id="task-due"
          type="date"
          {...register('due')}
          aria-invalid={Boolean(errors.due)}
          aria-describedby={errors.due ? 'task-due-error' : undefined}
        />
        {errors.due && (
          <p id="task-due-error" className="pv-field-error">
            {errors.due.message}
          </p>
        )}
        <div className="pv-callout">任务只加入本次演示，刷新后还原。</div>
        <footer className="pv-form-footer">
          <Button type="button" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button type="submit">创建演示任务</Button>
        </footer>
      </form>
    </Modal>
  );
}

export function TasksPage({
  tasks,
  onOpenTask,
  onCreate,
}: {
  tasks: PreviewTask[];
  onOpenTask: (id: string) => void;
  onCreate: (task: Omit<PreviewTask, 'id'>) => void;
}) {
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const search = params.get('q') ?? '';
  const owner = params.get('owner') ?? 'all';
  const view = params.get('view') === 'list' ? 'list' : 'board';
  const updateParam = (key: string, value: string) =>
    setParams(
      () => {
        // React Router search updates do not queue like setState; read the committed URL.
        const next = new URLSearchParams(window.location.search);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true, flushSync: true },
    );
  const filtered = tasks.filter(
    (task) =>
      (owner === 'all' || task.owner === owner) &&
      (task.title + task.id).toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <>
      <PageHeading
        title="AIFlow 研发平台"
        description="连接需求、计划与行动，构建团队的协作工作区。"
      >
        <div className="pv-team-avatars">
          <Avatar name="林沐" small />
          <Avatar name="陈晨" small />
          <Avatar name="周然" small />
          <span>3 位成员</span>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus />
          新建任务
        </Button>
      </PageHeading>
      <div className="pv-project-tabbar">
        <span>项目 /</span>
        <strong>任务</strong>
        <span className="pv-project-tab-meta">
          <span className="pv-focus-dot pv-bg-success" /> 迭代 04 · 核心协作{' '}
          <span className="pv-subtle">10.26 至 11.06</span>
        </span>
      </div>
      <section className="pv-task-toolbar">
        <div className="pv-segmented">
          <button
            type="button"
            aria-pressed={view === 'board'}
            className={view === 'board' ? 'active' : ''}
            onClick={() => updateParam('view', '')}
          >
            <Columns3 size={15} />
            看板
          </button>
          <button
            type="button"
            aria-pressed={view === 'list'}
            className={view === 'list' ? 'active' : ''}
            onClick={() => updateParam('view', 'list')}
          >
            <List size={15} />
            列表
          </button>
        </div>
        <label className="pv-search-input">
          <Search size={15} />
          <input
            aria-label="搜索任务"
            placeholder="搜索任务名称或编号…"
            value={search}
            onChange={(event) => updateParam('q', event.target.value)}
          />
        </label>
        <label className="pv-select-label">
          <SlidersHorizontal size={14} />
          <select
            aria-label="筛选负责人"
            value={owner}
            onChange={(event) => updateParam('owner', event.target.value)}
          >
            <option value="all">全部负责人</option>
            {['林沐', '陈晨', '周然'].map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <span className="pv-toolbar-count">{filtered.length} 项任务</span>
      </section>
      {filtered.length === 0 ? (
        <EmptyFilter
          onReset={() => {
              setParams({}, { replace: true, flushSync: true });
          }}
        />
      ) : view === 'board' ? (
        <div className="pv-board-scroll">
          <div className="pv-board">
            {(Object.keys(statuses) as TaskStatus[]).map((status) => {
              const statusTasks = filtered.filter((task) => task.status === status);
              return (
                <section
                  key={status}
                  className="pv-board-column"
                  aria-label={statuses[status].name + '任务'}
                >
                  <header>
                    <StatusBadge status={status} />
                    <span className="pv-column-count">{statusTasks.length}</span>
                  </header>
                  <div className="pv-board-cards">
                    {statusTasks.map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        className="pv-task-card"
                        aria-label={task.id + ' ' + task.title}
                        onClick={() => onOpenTask(task.id)}
                      >
                        <span className="pv-card-top">
                          <span>{task.id}</span>
                          <span className={'pv-priority pv-' + task.priority.toLowerCase()}>
                            {task.priority}
                          </span>
                        </span>
                        <strong>{task.title}</strong>
                        <span className="pv-card-description">{task.requirement}</span>
                        {status === 'blocked' && (
                          <span className="pv-block-reason">等待外部配置，需协调</span>
                        )}
                        <span className="pv-card-bottom">
                          <span
                            className={
                              task.due < '2026-10-28' && status !== 'done' ? 'pv-danger-text' : ''
                            }
                          >
                            <CalendarDays size={13} />
                            {task.due.slice(5).replace('-', '.')}
                            {task.due === '2026-10-28' && ' 今天'}
                          </span>
                          <span className="pv-card-comments">
                            {task.comments > 0 && (
                              <>
                                <MessageSquare size={13} />
                                {task.comments}
                              </>
                            )}
                            <Avatar name={task.owner} small />
                          </span>
                        </span>
                      </button>
                    ))}
                    {statusTasks.length === 0 && (
                      <p className="pv-column-empty">暂无{statuses[status].name}任务</p>
                    )}
                  </div>
                  {status === 'todo' && (
                    <button
                      type="button"
                      className="pv-column-add"
                      onClick={() => setCreating(true)}
                    >
                      <Plus size={15} /> 添加任务
                    </button>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="pv-panel pv-table-scroll">
          <table className="pv-table">
            <thead>
              <tr>
                <th>任务名称</th>
                <th>状态</th>
                <th>优先级</th>
                <th>负责人</th>
                <th>截止日期</th>
                <th>预估工时</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((task) => (
                <tr key={task.id}>
                  <td>
                    <button
                      className="pv-task-title"
                      type="button"
                      onClick={() => onOpenTask(task.id)}
                    >
                      <span className="pv-subtle">{task.id}</span>
                      {task.title}
                    </button>
                  </td>
                  <td>
                    <StatusBadge status={task.status} />
                  </td>
                  <td>
                    <span className={'pv-priority pv-' + task.priority.toLowerCase()}>
                      {task.priority}
                    </span>
                  </td>
                  <td>
                    <span className="pv-inline">
                      <Avatar name={task.owner} small />
                      {task.owner}
                    </span>
                  </td>
                  <td>{task.due.slice(5)}</td>
                  <td>{task.estimate}h</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="pv-board-footnote">
        <span>看板按执行状态分组，已取消任务不单独成列。</span>
        <span>点击任务可查看详情</span>
      </div>
      {creating && (
        <NewTask
          onClose={() => setCreating(false)}
          onCreate={(values) => {
            onCreate({
              ...values,
              status: 'todo',
              comments: 0,
              estimate: 0,
              requirement: '团队协作优化',
            });
            setCreating(false);
          }}
        />
      )}
    </>
  );
}
