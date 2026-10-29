import { z } from 'zod';

export const taskStatus = z.enum(['todo', 'in_progress', 'blocked', 'done', 'cancelled']);
export const requirementStatus = z.enum(['draft', 'confirmed', 'in_progress', 'done', 'cancelled']);
