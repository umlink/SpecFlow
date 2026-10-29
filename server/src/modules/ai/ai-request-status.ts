import { z } from 'zod';

export const aiRequestStatus = z.enum(['processing', 'success', 'failed', 'invalid']);
