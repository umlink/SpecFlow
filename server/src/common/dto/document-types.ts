import { z } from 'zod';

/** Project content types that can own comments or be referenced from comments. */
export const projectDocumentTypeSchema = z.enum(['requirement', 'task', 'defect']);
