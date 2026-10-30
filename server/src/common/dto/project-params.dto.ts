import { z } from 'zod';

export const projectScopeParams = z.strictObject({ tenantId: z.uuidv7(), projectId: z.uuidv7() });
export const projectItemParams = projectScopeParams.extend({ id: z.uuidv7() });
export type ProjectScopeParams = z.infer<typeof projectScopeParams>;
export type ProjectItemParams = z.infer<typeof projectItemParams>;
