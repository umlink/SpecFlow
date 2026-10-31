import type { TaskStatus } from './schemas';
export const boardStatuses = ['todo', 'in_progress', 'blocked', 'done'] as const;
export type BoardStatus = (typeof boardStatuses)[number];
export type BoardAction = BoardStatus | 'cancel' | 'reopen';
export function canMoveTask(from: TaskStatus, to: BoardStatus): boolean {
  return from !== 'done' && from !== 'cancelled' && from !== to;
}

export function canActOnTask(from: TaskStatus, action: BoardAction): boolean {
  if (action === 'reopen') return from === 'done' || from === 'cancelled';
  if (action === 'cancel') return from !== 'done' && from !== 'cancelled';
  return canMoveTask(from, action);
}
