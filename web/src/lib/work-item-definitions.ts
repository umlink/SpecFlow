import { z } from 'zod';

export const priorityValues = ['P0', 'P1', 'P2', 'P3'] as const;
export const prioritySchema = z.enum(priorityValues);
export type Priority = z.infer<typeof prioritySchema>;

export const taskStatusValues = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'] as const;
export const taskStatusSchema = z.enum(taskStatusValues);
export type TaskStatus = z.infer<typeof taskStatusSchema>;
export const taskExecutionStatusValues = ['todo', 'in_progress', 'blocked'] as const;
export const taskExecutionStatusSchema = z.enum(taskExecutionStatusValues);

export const requirementStatusValues = [
  'draft',
  'confirmed',
  'in_progress',
  'done',
  'cancelled',
] as const;
export const requirementStatusSchema = z.enum(requirementStatusValues);
export type RequirementStatus = z.infer<typeof requirementStatusSchema>;
export const requirementUnfinishedStatusValues = ['draft', 'confirmed', 'in_progress'] as const;

// Callers rendering historical or externally supplied strings retain their existing fallback.
export const taskStatusLabels: Readonly<Record<string, string>> = {
  todo: '待办',
  in_progress: '进行中',
  blocked: '阻塞',
  done: '已完成',
  cancelled: '已取消',
} satisfies Record<TaskStatus, string>;
export const requirementStatusLabels: Readonly<Record<string, string>> = {
  draft: '草案',
  confirmed: '已确认',
  in_progress: '实现中',
  done: '已完成',
  cancelled: '已取消',
} satisfies Record<RequirementStatus, string>;
export const priorityLabels: Readonly<Record<string, string>> = {
  P0: 'P0',
  P1: 'P1',
  P2: 'P2',
  P3: 'P3',
} satisfies Record<Priority, string>;

export function isPriority(value: unknown): value is Priority {
  return prioritySchema.safeParse(value).success;
}
