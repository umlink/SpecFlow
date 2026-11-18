import { z } from 'zod';

export const iterationStatusValues = [
  'not_started',
  'in_development',
  'in_testing',
  'pending_release',
  'published',
] as const;
export const iterationStatus = z.enum(iterationStatusValues);
export const schedulableIterationStatus = iterationStatus.exclude(['published']);
