import { useState } from 'react';
import { Link } from 'react-router';
import { CalendarDays, Check, Clock3, MessageSquare, Paperclip } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, Modal, StatusBadge } from './preview-components';
import { previewPath } from './preview-data';
import type { PreviewTask, TimeEntry } from './preview-data';

export function TaskDetail({
  task,
  entries,
  onClose,
}: {
  task: PreviewTask;
  entries: TimeEntry[];
  onClose: () => void;
}) {
  const [tab, setTab] = useState('详情');
  const taskEntries = entries.filter((entry) => entry.taskId === task.id);
  return (
    <Modal title={task.id} subtitle="AIFlow 研发平台 / 迭代 04" wide expandable onClose={onClose}>
      <div className="pv-detail-title">
        <StatusBadge status={task.status} />
        <h2>{task.title}</h2>
        <p>由陈晨创建于 10 月 26 日 · 演示只读详情</p>
      </div>
      <div className="pv-detail-grid">
        <div>
          <div className="pv-tabs">
            {['详情', '评论', '附件', '工时'].map((item) => (
              <button
                key={item}
                type="button"
                className={tab === item ? 'active' : ''}
                onClick={() => setTab(item)}
              >
                {item}
              </button>
            ))}
          </div>
          {tab === '详情' && (
            <div className="pv-prose">
              <h3>任务说明</h3>
              <p>{task.description}</p>
              {task.status === 'blocked' && (
                <div className="pv-callout pv-callout-warning">
                  <strong>阻塞原因</strong>
                  <p>等待部署方提供私有空间与域名配置，确认后继续接入验证。</p>
                </div>
              )}
              <h3>交付核对</h3>
              <p className="pv-check-line">
                <Check size={16} /> 交互与现有产品规格保持一致
              </p>
              <p className="pv-check-line">
                <Check size={16} /> 覆盖空状态、异常反馈与键盘访问
              </p>
              <p className="pv-check-line">
                <Check size={16} /> 完成桌面三档视口核对
              </p>
              <div className="pv-callout">关联需求：{task.requirement}</div>
            </div>
          )}
          {tab === '评论' && (
            <div className="pv-comment">
              <Avatar name="陈晨" />
              <div>
                <strong>
                  陈晨 <small>10 月 28 日 09:30</small>
                </strong>
                <p>请重点核对保存失败后草稿保留的交互，完成后我们一起走查。</p>
                <span className="pv-subtle">
                  <MessageSquare size={13} /> 示例讨论
                </span>
              </div>
            </div>
          )}
          {tab === '附件' && (
            <div className="pv-state pv-state-compact">
              <Paperclip />
              <h3>暂时没有附件</h3>
              <p>后续由应用鉴权访问项目附件。</p>
            </div>
          )}
          {tab === '工时' && (
            <div className="pv-prose">
              {taskEntries.map((entry) => (
                <div key={entry.id} className="pv-time-detail">
                  <span>
                    {entry.date}
                    <small>{entry.note}</small>
                  </span>
                  <strong>{entry.hours}h</strong>
                </div>
              ))}
              {taskEntries.length === 0 && <p>当前任务暂无演示工时记录。</p>}
              <Link className="pv-text-link" to={previewPath('time')}>
                前往我的工时 <Clock3 size={14} />
              </Link>
            </div>
          )}
        </div>
        <aside className="pv-detail-meta">
          <h3>任务属性</h3>
          <dl>
            <dt>负责人</dt>
            <dd>
              <Avatar name={task.owner} small />
              {task.owner}
            </dd>
            <dt>优先级</dt>
            <dd>
              <span className={'pv-priority pv-' + task.priority.toLowerCase()}>
                {task.priority}
              </span>
            </dd>
            <dt>截止日期</dt>
            <dd>
              <CalendarDays size={14} />
              {task.due}
            </dd>
            <dt>预估工时</dt>
            <dd>
              <Clock3 size={14} />
              {task.estimate} 小时
            </dd>
            <dt>所属迭代</dt>
            <dd>迭代 04 · 核心协作</dd>
          </dl>
          <Link className="pv-detail-time-link" to={previewPath('time')}>
            记录工时
          </Link>
          <p className="pv-help">状态变更由真实服务端校验；本轮详情用于交互设计预览。</p>
        </aside>
      </div>
      <footer className="pv-dialog-footer">
        <span>仅展示演示数据</span>
        <Button variant="outline" onClick={onClose}>
          关闭详情
        </Button>
      </footer>
    </Modal>
  );
}
