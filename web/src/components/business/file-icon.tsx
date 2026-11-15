import {
  Archive,
  File,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Film,
  Music,
  Presentation,
} from 'lucide-react';
import { cn } from '@/lib/utils';

type FileAppearance = { extensions: readonly string[]; Icon: typeof File; color: string };
const mediaColor = 'text-violet-600 dark:text-violet-400';
const defaultAppearance = { Icon: File, color: 'text-slate-500 dark:text-slate-400' };
const fileAppearances: readonly FileAppearance[] = [
  {
    extensions: ['zip', 'rar', '7z', 'gz', 'tar'],
    Icon: Archive,
    color: 'text-amber-600 dark:text-amber-400',
  },
  { extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'], Icon: FileImage, color: mediaColor },
  {
    extensions: ['xls', 'xlsx', 'csv', 'tsv'],
    Icon: FileSpreadsheet,
    color: 'text-emerald-600 dark:text-emerald-400',
  },
  {
    extensions: ['ppt', 'pptx'],
    Icon: Presentation,
    color: 'text-orange-600 dark:text-orange-400',
  },
  { extensions: ['mp3', 'wav', 'ogg', 'm4a'], Icon: Music, color: mediaColor },
  { extensions: ['mp4', 'webm', 'mov'], Icon: Film, color: mediaColor },
  {
    extensions: ['json', 'xml', 'yaml', 'yml'],
    Icon: FileCode2,
    color: 'text-cyan-600 dark:text-cyan-400',
  },
  { extensions: ['pdf'], Icon: FileText, color: 'text-red-600 dark:text-red-400' },
  { extensions: ['doc', 'docx', 'rtf'], Icon: FileText, color: 'text-blue-600 dark:text-blue-400' },
  { extensions: ['txt', 'md', 'log'], Icon: FileText, color: defaultAppearance.color },
];

export function FileIcon({ name, className }: { name: string; className?: string }) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const { Icon, color } =
    fileAppearances.find(({ extensions }) => extensions.includes(ext)) ?? defaultAppearance;
  return <Icon aria-hidden="true" className={cn('size-4 shrink-0', color, className)} />;
}
