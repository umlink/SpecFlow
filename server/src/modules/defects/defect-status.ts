import { z } from 'zod';

export const defectStatus = z.enum([
  'reported',
  'in_progress',
  'waiting_design',
  'ready_for_retest',
  'closed',
  'reopened',
]);
