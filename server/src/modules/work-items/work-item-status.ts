import { z } from 'zod';

export const taskStatusValues = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'] as const;
export const taskStatus = z.enum(taskStatusValues);
export const taskExecutionStatusValues = ['todo', 'in_progress', 'blocked'] as const;
export const taskExecutionStatus = z.enum(taskExecutionStatusValues);
export const taskTerminalStatusValues = ['done', 'cancelled'] as const;
export const taskTerminalStatus = z.enum(taskTerminalStatusValues);

export const requirementStatusValues = [
  'draft',
  'confirmed',
  'in_progress',
  'done',
  'cancelled',
] as const;
export const requirementStatus = z.enum(requirementStatusValues);
export const requirementUnfinishedStatusValues = ['draft', 'confirmed', 'in_progress'] as const;
export const requirementUnfinishedStatus = z.enum(requirementUnfinishedStatusValues);
export const requirementTerminalStatusValues = ['done', 'cancelled'] as const;
export const requirementTerminalStatus = z.enum(requirementTerminalStatusValues);
