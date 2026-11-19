import { getSessionSnapshot } from '@/lib/auth/session';
import type { RequirementFormValues } from './schemas';

export type CreateRequirementScope = { userId: string; tenantId: string; projectId: string };
export type PendingRequirementCreate = {
  scope: CreateRequirementScope;
  key: string;
  values: RequirementFormValues;
  startedAt: number;
  blocked: boolean;
  message?: string;
};

// Only this SPA's memory: never persist requirement bodies or credentials.
const records = new Map<string, PendingRequirementCreate>();
const listeners = new Set<() => void>();
const scopeKey = (scope: CreateRequirementScope) =>
  JSON.stringify([scope.userId, scope.tenantId, scope.projectId]);
export const requirementCreateLifetimeMs = 7 * 24 * 60 * 60 * 1000;
export function isCurrentCreateScope(scope: CreateRequirementScope): boolean {
  const session = getSessionSnapshot();
  return (
    session.status === 'authenticated' &&
    session.user?.id === scope.userId &&
    session.tenantId === scope.tenantId
  );
}
export function readPendingRequirement(scope: CreateRequirementScope) {
  const session = getSessionSnapshot();
  // Keep the same identity's frozen request/leave warning visible during /me
  // refresh. Reading this record does not authorize submitting or updating it.
  const canRead =
    (session.status === 'authenticated' || session.status === 'initializing') &&
    session.user?.id === scope.userId &&
    session.tenantId === scope.tenantId;
  return canRead ? records.get(scopeKey(scope)) : undefined;
}
export function subscribePendingRequirements(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function savePendingRequirement(record: PendingRequirementCreate): void {
  if (!isCurrentCreateScope(record.scope)) return;
  records.set(scopeKey(record.scope), record);
  listeners.forEach((listener) => listener());
}
export function clearPendingRequirement(record: PendingRequirementCreate): void {
  if (!isCurrentCreateScope(record.scope)) return;
  if (records.get(scopeKey(record.scope))?.key !== record.key) return;
  records.delete(scopeKey(record.scope));
  listeners.forEach((listener) => listener());
}
