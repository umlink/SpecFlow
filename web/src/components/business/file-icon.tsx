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

export function FileIcon({ name, className }: { name: string; className?: string }) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const Icon = ['zip', 'rar', '7z', 'gz', 'tar'].includes(ext)
    ? Archive
    : ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)
      ? FileImage
      : ['xls', 'xlsx', 'csv', 'tsv'].includes(ext)
        ? FileSpreadsheet
        : ['ppt', 'pptx'].includes(ext)
          ? Presentation
          : ['mp3', 'wav', 'ogg', 'm4a'].includes(ext)
            ? Music
            : ['mp4', 'webm', 'mov'].includes(ext)
              ? Film
              : ['json', 'xml', 'yaml', 'yml'].includes(ext)
                ? FileCode2
                : ['pdf', 'doc', 'docx', 'txt', 'md', 'log', 'rtf'].includes(ext)
                  ? FileText
                  : File;
  const color = ['xls', 'xlsx', 'csv', 'tsv'].includes(ext)
    ? 'text-emerald-600 dark:text-emerald-400'
    : ['doc', 'docx', 'rtf'].includes(ext)
      ? 'text-blue-600 dark:text-blue-400'
      : ext === 'pdf'
        ? 'text-red-600 dark:text-red-400'
        : ['ppt', 'pptx'].includes(ext)
          ? 'text-orange-600 dark:text-orange-400'
          : ['zip', 'rar', '7z', 'gz', 'tar'].includes(ext)
            ? 'text-amber-600 dark:text-amber-400'
            : [
                  'png',
                  'jpg',
                  'jpeg',
                  'gif',
                  'webp',
                  'mp3',
                  'wav',
                  'ogg',
                  'm4a',
                  'mp4',
                  'webm',
                  'mov',
                ].includes(ext)
              ? 'text-violet-600 dark:text-violet-400'
              : ['json', 'xml', 'yaml', 'yml'].includes(ext)
                ? 'text-cyan-600 dark:text-cyan-400'
                : 'text-slate-500 dark:text-slate-400';
  return <Icon aria-hidden="true" className={cn('size-4 shrink-0', color, className)} />;
}
