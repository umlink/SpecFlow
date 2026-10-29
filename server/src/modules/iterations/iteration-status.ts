import { z } from 'zod';

export const iterationStatus = z.enum(['planned', 'active', 'completed']);
