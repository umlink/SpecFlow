import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AlertCircle, Circle, Inbox, LockKeyhole, Maximize2, Minimize2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { statuses } from './preview-data';
import type { TaskStatus } from './preview-data';

export function StatusBadge({ status }: { status: TaskStatus }) {
  const item = statuses[status];
  return (
    <span className={'pv-status pv-' + item.className}>
      <span />
      {item.name}
    </span>
  );
}

export function Avatar({ name, small = false }: { name: string; small?: boolean }) {
  return (
    <span title={name} className={'pv-avatar ' + (small ? 'pv-avatar-small' : '')}>
      {name.slice(-1)}
    </span>
  );
}

export function PageHeading({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="pv-page-heading">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="pv-heading-actions">{children}</div>
    </div>
  );
}

export function Modal({
  title,
  subtitle,
  children,
  onClose,
  wide = false,
  expandable = false,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  expandable?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [full, setFull] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={'pv-dialog ' + (wide ? 'pv-dialog-wide ' : '') + (full ? 'pv-dialog-full' : '')}
      onCancel={(event) => {
        event.preventDefault();
        if (full) setFull(false);
        else onClose();
      }}
    >
      <header className="pv-dialog-header">
        <div>
          <h2 id={titleId}>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="pv-inline">
          {expandable && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={full ? '退出全屏' : '全屏查看'}
              onClick={() => setFull(!full)}
            >
              {full ? <Minimize2 /> : <Maximize2 />}
            </Button>
          )}
          <Button variant="ghost" size="icon" aria-label="关闭弹窗" onClick={onClose}>
            <X />
          </Button>
        </div>
      </header>
      <div className="pv-dialog-content">{children}</div>
    </dialog>
  );
}

export type PreviewState = 'default' | 'loading' | 'empty' | 'error' | 'forbidden';
export function PageState({ state, onReset }: { state: PreviewState; onReset: () => void }) {
  if (state === 'loading')
    return (
      <div className="pv-loading" role="status" aria-label="正在加载页面">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="pv-skeleton" />
        ))}
        <p>正在加载…</p>
      </div>
    );
  const content =
    state === 'error'
      ? {
          icon: AlertCircle,
          title: '暂时无法加载',
          text: '请稍后重试，当前编辑内容会保留。',
          action: '重新加载',
        }
      : state === 'forbidden'
        ? {
            icon: LockKeyhole,
            title: '暂无访问权限',
            text: '请联系组织管理员确认当前项目或设置的访问资格。',
            action: '返回可访问预览',
          }
        : {
            icon: Inbox,
            title: '这里还没有内容',
            text: '后续的任务与记录会在这里展示。',
            action: '查看演示内容',
          };
  const Icon = content.icon;
  return (
    <section className="pv-state" role={state === 'error' ? 'alert' : 'status'}>
      <div className="pv-state-icon">
        <Icon />
      </div>
      <h2>{content.title}</h2>
      <p>{content.text}</p>
      <Button variant="outline" onClick={onReset}>
        {content.action}
      </Button>
    </section>
  );
}

export function EmptyFilter({ onReset }: { onReset: () => void }) {
  return (
    <div className="pv-state pv-state-compact">
      <Circle size={24} />
      <h2>没有匹配的任务</h2>
      <p>试试其他关键词，或清除筛选条件。</p>
      <Button variant="outline" onClick={onReset}>
        清除筛选
      </Button>
    </div>
  );
}
