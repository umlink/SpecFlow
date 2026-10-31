import { z } from 'zod';

export const uuidV7PathSchema = z.uuidv7();
// Nest's unrestricted ParseUUIDPipe also accepts Max UUID in mixed/upper case.
// Zod uuid() handles RFC versions/Nil, but needs this branch to preserve that range.
export const uuidPathSchema = z
  .uuid()
  .or(z.string().regex(/^[fF]{8}-[fF]{4}-[fF]{4}-[fF]{4}-[fF]{12}$/));
export const tenantScopeParams = z.strictObject({ tenantId: uuidV7PathSchema });
export const projectScopeParams = tenantScopeParams.extend({ projectId: uuidV7PathSchema });
export const projectItemParams = projectScopeParams.extend({ id: uuidV7PathSchema });
export const requirementScopeParams = projectScopeParams.extend({
  requirementId: uuidV7PathSchema,
});
export const requirementItemParams = requirementScopeParams.extend({ id: uuidV7PathSchema });
export type ProjectScopeParams = z.infer<typeof projectScopeParams>;
export type ProjectItemParams = z.infer<typeof projectItemParams>;
