import { useState } from 'react';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { CalendarDays, Check, Clock3, Info, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal, PageHeading } from '../preview-components';
import { previewToday, week } from '../preview-data';
import type { PreviewTask, TimeEntry } from '../preview-data';

function RecordTime({
  tasks,
  entries,
  taskId,
  date,
  onClose,
  onAdd,
}: {
  tasks: PreviewTask[];
  entries: TimeEntry[];
  taskId: string;
  date: string;
  onClose: () => void;
  onAdd: (entry: Omit<TimeEntry, 'id'>) => void;
}) {
  const schema = z
    .object({
      taskId: z.string().min(1, '请选择任务'),
      date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, '请选择工作日期')
        .refine(
          (value) => value >= '2026-10-26' && value <= previewToday,
          '本预览仅可记录本周截至今天的工时',
        ),
      hours: z
        .number({ error: '请填写有效工时' })
        .min(0.5, '工时至少为 0.5 小时')
        .max(24, '单日工时不能超过 24 小时')
        .multipleOf(0.5, '请按 0.5 小时的步长填写'),
      note: z.string().max(300, '备注最多 300 字'),
    })
    .superRefine((values, context) => {
      const total = entries
        .filter((entry) => entry.date === values.date)
        .reduce((sum, entry) => sum + entry.hours, 0);
      if (values.hours + total > 24)
        context.addIssue({
          code: 'custom',
          path: ['hours'],
          message: '当天已记录 ' + total + ' 小时，新增后不能超过 24 小时',
        });
    });
  type Values = z.infer<typeof schema>;
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { taskId, date, hours: 0.5, note: '' },
  });
  const selectedDate = useWatch({ control, name: 'date' });
  const selectedTask = useWatch({ control, name: 'taskId' });
  const previousEntries = entries.filter(
    (entry) => entry.taskId === selectedTask && entry.date === selectedDate,
  );
  return (
    <Modal title="记录工时" subtitle="每条记录对应实际完成的一段工作" onClose={onClose}>
      <form
        className="pv-form"
        onSubmit={(event) => {
          void handleSubmit(onAdd)(event);
        }}
        noValidate
      >
        <label htmlFor="time-task">关联任务</label>
        <select id="time-task" {...register('taskId')}>
          {tasks
            .filter((task) => task.owner === '林沐')
            .map((task) => (
              <option key={task.id} value={task.id}>
                {task.id} · {task.title}
              </option>
            ))}
        </select>
        <div className="pv-form-columns">
          <div>
            <label htmlFor="time-date">工作日期</label>
            <input
              id="time-date"
              type="date"
              min="2026-10-26"
              max={previewToday}
              {...register('date')}
              aria-invalid={Boolean(errors.date)}
              aria-describedby={errors.date ? 'time-date-error' : undefined}
            />
            {errors.date && (
              <p id="time-date-error" className="pv-field-error">
                {errors.date.message}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="time-hours">投入工时（小时）</label>
            <input
              id="time-hours"
              type="number"
              min="0.5"
              max="24"
              step="0.5"
              {...register('hours', { valueAsNumber: true })}
              aria-invalid={Boolean(errors.hours)}
              aria-describedby={errors.hours ? 'time-hours-error' : 'time-hours-help'}
            />
            {errors.hours ? (
              <p id="time-hours-error" className="pv-field-error">
                {errors.hours.message}
              </p>
            ) : (
              <p id="time-hours-help" className="pv-help">
                0.5 小时起，按 0.5 小时递增
              </p>
            )}
          </div>
        </div>
        <label htmlFor="time-note">
          工作备注 <span className="pv-subtle">选填</span>
        </label>
        <textarea
          id="time-note"
          rows={3}
          {...register('note')}
          placeholder="简要记录本次完成的工作"
          aria-invalid={Boolean(errors.note)}
          aria-describedby={errors.note ? 'time-note-error' : undefined}
        />
        {errors.note && (
          <p id="time-note-error" className="pv-field-error">
            {errors.note.message}
          </p>
        )}
        {previousEntries.length > 0 && (
          <div className="pv-existing-entries">
            <strong>当日已有记录</strong>
            {previousEntries.map((entry) => (
              <p key={entry.id}>
                <span>{entry.note || '无备注'}</span>
                <b>{entry.hours}h</b>
              </p>
            ))}
            <small>本次记录会新增一条明细，不覆盖已有工时。</small>
          </div>
        )}
        <footer className="pv-form-footer">
          <Button type="button" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button type="submit">保存演示记录</Button>
        </footer>
      </form>
    </Modal>
  );
}

export function TimePage({
  tasks,
  entries,
  onAdd,
}: {
  tasks: PreviewTask[];
  entries: TimeEntry[];
  onAdd: (entry: Omit<TimeEntry, 'id'>) => void;
}) {
  const [recording, setRecording] = useState<{ taskId: string; date: string } | null>(null);
  const total = entries.reduce((sum, entry) => sum + entry.hours, 0);
  const todayTotal = entries
    .filter((entry) => entry.date === previewToday)
    .reduce((sum, entry) => sum + entry.hours, 0);
  const mine = tasks.filter((task) => task.owner === '林沐');
  const recent = [...entries].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
  return (
    <>
      <PageHeading title="我的工时" description="记录实际投入，让每一份工作都有迹可循。">
        <Button onClick={() => setRecording({ taskId: 'AF-128', date: previewToday })}>
          <Plus />
          记录工时
        </Button>
      </PageHeading>
      <div className="pv-time-summary">
        <div>
          <span className="pv-summary-icon">
            <Clock3 size={20} />
          </span>
          <div>
            <p>本周已记录</p>
            <strong>
              {total}
              <small>小时</small>
            </strong>
          </div>
        </div>
        <div>
          <span className="pv-summary-icon">
            <CalendarDays size={20} />
          </span>
          <div>
            <p>今日已记录</p>
            <strong>
              {todayTotal}
              <small>小时</small>
            </strong>
          </div>
        </div>
        <div>
          <span className="pv-summary-icon">
            <Check size={20} />
          </span>
          <div>
            <p>已有记录的工作日</p>
            <strong>
              {new Set(entries.map((entry) => entry.date)).size}
              <small>天</small>
            </strong>
          </div>
        </div>
        <p className="pv-summary-note">
          记录属于你自己的工作节奏
          <br />
          工时仅作投入参考，不作为绩效评价
        </p>
      </div>
      <section className="pv-panel">
        <header className="pv-panel-heading">
          <div>
            <h2>工时周视图</h2>
            <p>点击日期单元格，查看明细并新增记录</p>
          </div>
          <span className="pv-date-range">
            <CalendarDays size={15} />
            2026.10.26 至 11.01<span className="pv-soft-label">本周</span>
          </span>
        </header>
        <div className="pv-table-scroll">
          <table className="pv-table pv-time-grid">
            <thead>
              <tr>
                <th>项目 / 任务</th>
                {week.map((day) => (
                  <th key={day.date} className={day.date === previewToday ? 'pv-today-cell' : ''}>
                    <span>
                      {day.label}
                      {day.date === previewToday && <i />}
                    </span>
                    <small>{day.short}</small>
                  </th>
                ))}
                <th>合计</th>
              </tr>
            </thead>
            <tbody>
              <tr className="pv-project-group">
                <td colSpan={9}>
                  <span className="pv-project-mini">A</span>AIFlow 研发平台{' '}
                  <span className="pv-subtle">{mine.length} 项任务</span>
                </td>
              </tr>
              {mine.map((task) => (
                <tr key={task.id}>
                  <td>
                    <span className="pv-time-task-name">{task.title}</span>
                    <small className="pv-subtle">{task.id}</small>
                  </td>
                  {week.map((day) => {
                    const value = entries
                      .filter((entry) => entry.taskId === task.id && entry.date === day.date)
                      .reduce((sum, entry) => sum + entry.hours, 0);
                    return (
                      <td
                        key={day.date}
                        className={
                          day.date === previewToday
                            ? 'pv-today-cell'
                            : day.date > previewToday
                              ? 'pv-future-cell'
                              : ''
                        }
                      >
                        <button
                          type="button"
                          disabled={day.date > previewToday}
                          aria-label={task.id + ' ' + day.date + ' 工时 ' + value + '小时'}
                          title={
                            day.date > previewToday
                              ? '不能记录未来日期的工时'
                              : '查看记录并新增一条明细'
                          }
                          onClick={() => setRecording({ taskId: task.id, date: day.date })}
                        >
                          {value ? (
                            <strong>{value.toFixed(1)}</strong>
                          ) : (
                            <span className="pv-zero">{day.date > previewToday ? '·' : '+'}</span>
                          )}
                        </button>
                      </td>
                    );
                  })}
                  <td>
                    <strong>
                      {entries
                        .filter((entry) => entry.taskId === task.id)
                        .reduce((sum, entry) => sum + entry.hours, 0)
                        .toFixed(1)}
                    </strong>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th>每日合计</th>
                {week.map((day) => (
                  <td key={day.date} className={day.date === previewToday ? 'pv-today-cell' : ''}>
                    {entries
                      .filter((entry) => entry.date === day.date)
                      .reduce((sum, entry) => sum + entry.hours, 0)
                      .toFixed(1)}
                  </td>
                ))}
                <td>{total.toFixed(1)}h</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <footer className="pv-panel-footer">
          <span>
            <Info size={14} />
            0.5h 起 · 单日不超过 24h · 未来日期不可填写
          </span>
          <span>组织时区：Asia/Shanghai</span>
        </footer>
      </section>
      <section className="pv-panel pv-recent-time">
        <header className="pv-panel-heading">
          <div>
            <h2>最近记录</h2>
            <p>每条记录保留独立的日期、时长与备注</p>
          </div>
          <span className="pv-subtle">共 {entries.length} 条记录</span>
        </header>
        <div className="pv-table-scroll">
          <table className="pv-table">
            <thead>
              <tr>
                <th>工作日期</th>
                <th>任务</th>
                <th>工作备注</th>
                <th>工时</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((entry) => (
                <tr key={entry.id}>
                  <td>{entry.date}</td>
                  <td>{tasks.find((task) => task.id === entry.taskId)?.title ?? entry.taskId}</td>
                  <td className="pv-subtle">{entry.note || '无备注'}</td>
                  <td>
                    <strong>{entry.hours}h</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {recording && (
        <RecordTime
          tasks={tasks}
          entries={entries}
          {...recording}
          onClose={() => setRecording(null)}
          onAdd={(entry) => {
            onAdd(entry);
            setRecording(null);
          }}
        />
      )}
    </>
  );
}
