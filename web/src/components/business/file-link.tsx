import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FileIcon } from './file-icon';

export function FileLink({
  href,
  name,
  children,
  className,
}: {
  href: string;
  name: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <a
      data-body-file=""
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      contentEditable={false}
      title={`在新标签页打开 ${name}`}
      onClick={(event) => event.stopPropagation()}
      className={cn(
        'group/file inline-flex max-w-full items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 text-sm text-theme-emphasis no-underline! hover:bg-muted/80',
        className,
      )}
    >
      <span contentEditable={false}>
        <FileIcon name={name} />
      </span>
      <span className="min-w-0 truncate">{children ?? name}</span>
      <ArrowUpRight
        aria-hidden="true"
        className="size-3.5 shrink-0 opacity-0 transition-opacity group-hover/file:opacity-100 group-focus-visible/file:opacity-100"
      />
    </a>
  );
}
