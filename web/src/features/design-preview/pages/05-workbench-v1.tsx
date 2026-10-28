import { useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CheckCheck,
  CircleAlert,
  Clock3,
  Flag,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, PageHeading, StatusBadge } from '../preview-components';
import { previewPath } from '../preview-data';
import type { PreviewTask, TimeEntry } from '../preview-data';

export function WorkbenchPage({
  tasks,
  entries,
  onOpenTask,
}: {
  tasks: PreviewTask[];
  entries: TimeEntry[];
  onOpenTask: (id: string) => void;
}) {
  const [tab, setTab] = useState('待处理');
  const mine = tasks.filter((task) => task.owner === '林沐');
  const pending = mine.filter((task) => task.status !== 'done');
  const done = mine.filter((task) => task.status === 'done');
  const visible = tab === '待处理' ? pending : done;
  const hours = entries.reduce((total, entry) => total + entry.hours, 0);
  const metrics = [
    {
      label: '待处理任务',
      value: pending.length,
      unit: '项',
      icon: CheckCheck,
      detail: '跨项目的个人待办',
    },
    {
      label: '今日到期',
      value: pending.filter((task) => task.due === '2026-10-28').length,
      unit: '项',
      icon: Flag,
      detail: '记得关注交付进度',
    },
    {
      label: '正在阻塞',
      value: pending.filter((task) => task.status === 'blocked').length,
      unit: '项',
      icon: CircleAlert,
      detail: '需要协调解决',
      warning: true,
    },
    { label: '本周已记录', value: hours, unit: 'h', icon: Clock3, detail: '2026.10.26 至 11.01' },
  ];
  return (
    <>
      <PageHeading
        title="上午好，林沐"
        description="今天是 10 月 28 日，星期三。把注意力放在重要的事情上。"
      >
        <Link className="pv-outline-link" to={previewPath('time')}>
          <Clock3 size={15} />
          记录工时
        </Link>
      </PageHeading>
      <div className="pv-metrics">
        {metrics.map((metric) => (
          <section key={metric.label} className="pv-metric">
            <div>
              <span>{metric.label}</span>
              <metric.icon size={17} />
            </div>
            <strong className={metric.warning ? 'pv-warning-text' : ''}>
              {metric.value}
              <small>{metric.unit}</small>
            </strong>
            <p>{metric.detail}</p>
          </section>
        ))}
      </div>
      <div className="pv-workbench-grid">
        <div className="pv-stack">
          <section className="pv-panel">
            <header className="pv-panel-heading">
              <div>
                <h2>
                  我的任务 <span className="pv-count">{pending.length}</span>
                </h2>
                <p>推进手头的工作，让计划持续向前</p>
              </div>
              <Link className="pv-subtle-link" to={previewPath('tasks')}>
                全部任务 <ArrowUpRight size={15} />
              </Link>
            </header>
            <div className="pv-tabs pv-inset">
              {['待处理', '已完成'].map((item) => (
                <button
                  type="button"
                  key={item}
                  className={tab === item ? 'active' : ''}
                  onClick={() => setTab(item)}
                >
                  {item}
                  <span>{item === '待处理' ? pending.length : done.length}</span>
                </button>
              ))}
            </div>
            <div className="pv-table-scroll">
              <table className="pv-table pv-workbench-table">
                <thead>
                  <tr>
                    <th>任务名称</th>
                    <th>状态</th>
                    <th>截止日期</th>
                    <th>负责人</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((task) => (
                    <tr key={task.id}>
                      <td>
                        <button
                          type="button"
                          className="pv-task-title"
                          onClick={() => onOpenTask(task.id)}
                        >
                          <span className="pv-subtle">{task.id}</span>
                          {task.title}
                        </button>
                        <span className="pv-row-caption">AIFlow 研发平台</span>
                      </td>
                      <td>
                        <StatusBadge status={task.status} />
                      </td>
                      <td className={task.due < '2026-10-28' ? 'pv-danger-text' : ''}>
                        {task.due.slice(5).replace('-', '.')}{' '}
                        {task.due === '2026-10-28' && <small>今天</small>}
                        {task.due < '2026-10-28' && <small>已逾期</small>}
                      </td>
                      <td>
                        <Avatar name={task.owner} small />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <footer className="pv-panel-footer">
              {pending.length} 项待处理，其中{' '}
              {pending.filter((task) => task.due < '2026-10-28').length} 项已逾期
              <Link to={previewPath('tasks')}>
                打开任务看板 <ArrowRight size={14} />
              </Link>
            </footer>
          </section>
          <section className="pv-panel">
            <header className="pv-panel-heading">
              <div>
                <h2>关注的项目</h2>
                <p>团队进度，一眼掌握</p>
              </div>
              <span className="pv-subtle">1 个项目</span>
            </header>
            <Link className="pv-project-overview" to={previewPath('tasks')}>
              <span className="pv-project-mark">A</span>
              <div className="pv-grow">
                <strong>
                  AIFlow 研发平台{' '}
                  <span className="pv-status pv-success">
                    <span />
                    进行中
                  </span>
                </strong>
                <p>
                  迭代 04 · 核心协作体验 <span>10.26 至 11.06</span>
                </p>
                <div className="pv-progress">
                  <span
                    style={{
                      width:
                        (tasks.filter((task) => task.status === 'done').length / tasks.length) *
                          100 +
                        '%',
                    }}
                  />
                </div>
                <div className="pv-project-progress">
                  <span>
                    {tasks.filter((task) => task.status === 'done').length} / {tasks.length}{' '}
                    项任务已完成
                  </span>
                  <span>
                    {Math.round(
                      (tasks.filter((task) => task.status === 'done').length / tasks.length) * 100,
                    )}
                    %
                  </span>
                </div>
              </div>
              <ArrowUpRight size={18} />
            </Link>
          </section>
        </div>
        <aside className="pv-stack">
          <section className="pv-panel pv-focus-panel">
            <header className="pv-panel-heading">
              <h2>
                <Sparkles size={17} /> 今日关注
              </h2>
              <span className="pv-soft-label">规则提示</span>
            </header>
            <div className="pv-focus-item">
              <span className="pv-focus-dot pv-bg-warning" />
              <div>
                <strong>1 项阻塞需要协调</strong>
                <p>七牛私有空间配置尚未就绪，可能影响附件接入计划。</p>
                <Button variant="outline" size="sm" onClick={() => onOpenTask('AF-122')}>
                  查看阻塞任务 <ArrowRight />
                </Button>
              </div>
            </div>
            <div className="pv-focus-item">
              <span className="pv-focus-dot pv-bg-info" />
              <div>
                <strong>需求详情页今日到期</strong>
                <p>先核对编辑与保存反馈，再安排交互走查。</p>
                <Button variant="ghost" size="sm" onClick={() => onOpenTask('AF-128')}>
                  查看任务 <ArrowUpRight />
                </Button>
              </div>
            </div>
          </section>
          <section className="pv-panel">
            <header className="pv-panel-heading">
              <h2>本周投入</h2>
              <span className="pv-subtle">个人记录</span>
            </header>
            <div className="pv-week-summary">
              <strong>
                {hours}
                <small>小时</small>
              </strong>
              <span>已记录 3 天</span>
            </div>
            <div className="pv-mini-chart" aria-label="本周工时分布">
              {['26', '27', '28', '29', '30'].map((day) => {
                const value = entries
                  .filter((entry) => entry.date === '2026-10-' + day)
                  .reduce((sum, entry) => sum + entry.hours, 0);
                return (
                  <div key={day}>
                    <span className="pv-bar-value">{value > 0 ? value + 'h' : ''}</span>
                    <div className={'pv-bar-track ' + (day === '28' ? 'pv-bar-today' : '')}>
                      <span style={{ height: Math.max(3, (value / 8) * 100) + '%' }} />
                    </div>
                    <span>
                      {day === '28'
                        ? '今天'
                        : '周' + ({ '26': '一', '27': '二', '29': '四', '30': '五' }[day] ?? '')}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="pv-mini-chart-footer">
              <ArrowDownRight size={15} />
              仅用于投入参考，不作为绩效评价
            </div>
          </section>
          <div className="pv-small-note">
            <span className="pv-soft-label">本期目标</span>
            <p>让需求、任务与工时形成一个清晰的协作闭环。</p>
            <span>迭代 04 · 还剩 7 个工作日</span>
          </div>
        </aside>
      </div>
    </>
  );
}
