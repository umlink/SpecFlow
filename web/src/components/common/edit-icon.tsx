import { PenLine } from 'lucide-react';
import { cn } from 'cn';

export function EditIcon({ className }: { className?: string }) {
  return <PenLine aria-hidden="true" className={cn('text-theme-emphasis', className)} />;
}
