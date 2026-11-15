import { taskLinkInPlace } from '@/lib/task-navigation';
import { defectLinkInPlace } from '@/lib/defect-navigation';
import { useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { Link, useNavigate } from 'react-router';
import { useRef, useState } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import {
  notificationTargetPath,
  notificationTypeIcons,
  notificationTypeLabels,
  relativeTime,
} from './format';
import type { NotificationItem } from './schemas';

/** A read/unread row that degrades to plain text when the source is gone or no longer permitted. */
export function NotificationRow({
  tenantId,
  item,
  onOpen,
}: {
  tenantId: string;
  item: NotificationItem;
  onOpen: (item: NotificationItem) => Promise<boolean>;
}) {
  const navigate = useNavigate();
  const opening = useRef(false);
  const [pending, setPending] = useState(false);
  const Icon = notificationTypeIcons[item.type];
  const location = useLocation();
  const target = notificationTargetPath(tenantId, item);
  const source = location.pathname + location.search + location.hash;
  const to = target ? defectLinkInPlace(taskLinkInPlace(target, source), source) : null;
  const unread = item.readAt === null;
  const content = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full',
          unread
            ? 'bg-[var(--status-progress-bg)] text-[var(--status-progress)]'
            : 'bg-muted text-muted-foreground',
        )}
      >
        <Icon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className={cn('truncate text-sm', unread ? 'font-medium' : 'text-foreground')}>
            {item.available ? (item.title ?? notificationTypeLabels[item.type]) : '内容已不可用'}
          </span>
          {unread && (
            <span className="shrink-0">
              <span
                aria-hidden="true"
                className="block size-1.5 rounded-full bg-[var(--status-danger)]"
              />
              <span className="sr-only">未读</span>
            </span>
          )}
          {pending && (
            <span
              role="status"
              className="inline-flex items-center gap-1 text-xs text-muted-foreground"
            >
              <Spinner aria-hidden="true" />
              正在打开…
            </span>
          )}
        </span>
        {item.available ? (
          item.body ? (
            <span className="line-clamp-2 text-xs text-muted-foreground">{item.body}</span>
          ) : null
        ) : (
          <span className="text-xs text-muted-foreground">
            来源已删除，或你已不再拥有该内容的访问权限；旧内容不再展示。
          </span>
        )}
        <span className="text-xs text-muted-foreground">
          {notificationTypeLabels[item.type]} · {relativeTime(item.createdAt)}
        </span>
      </span>
    </>
  );
  const className = 'flex w-full items-start gap-3 rounded-lg px-3 py-3 text-left';
  if (!to)
    return (
      <div className={cn(className, 'opacity-80')}>
        {content}
        {unread && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => {
              if (opening.current) return;
              opening.current = true;
              setPending(true);
              void onOpen(item).finally(() => {
                opening.current = false;
                setPending(false);
              });
            }}
          >
            标记已读
          </Button>
        )}
      </div>
    );
  return (
    <Link
      to={to}
      aria-busy={pending}
      onClick={(event) => {
        if (!unread) return;
        if (
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          event.button !== 0
        ) {
          void onOpen(item);
          return;
        }
        event.preventDefault();
        if (opening.current) return;
        opening.current = true;
        setPending(true);
        void onOpen(item)
          .then((allowed) => {
            if (allowed) void navigate(to);
          })
          .finally(() => {
            opening.current = false;
            setPending(false);
          });
      }}
      className={cn(className, 'transition-colors hover:bg-accent/60')}
    >
      {content}
    </Link>
  );
}
