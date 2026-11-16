import { z } from 'zod';
import { pageQuery } from '../../work-items/work-item.dto.js';

export const moduleName = z.string().trim().min(1).max(100);
export const businessModule = z.strictObject({
  id: z.uuid(),
  requirementId: z.uuid(),
  name: moduleName,
  version: z.number().int().nonnegative(),
});
export const businessModuleList = z.strictObject({
  items: z.array(businessModule),
  version: z.number().int().nonnegative(),
  sourceVersion: z.number().int().nonnegative(),
  prdVersion: z.number().int().nonnegative(),
});
export const businessModuleBatchResult = businessModuleList.pick({ items: true, version: true });
export const businessModuleUpdateResult = z.strictObject({
  item: businessModule,
  version: z.number().int().nonnegative(),
});
export const businessModuleDeleteResult = businessModuleList.pick({ version: true });
export const businessModuleBatch = z.strictObject({
  version: z.number().int().nonnegative(),
  names: z.array(moduleName).min(1).max(100),
  sourceVersion: z.number().int().nonnegative().optional(),
  prdVersion: z.number().int().nonnegative().optional(),
});
export const businessModulePatch = z.strictObject({
  version: z.number().int().nonnegative(),
  name: moduleName,
});
export const businessModuleDelete = businessModulePatch.omit({ name: true });
export const businessModuleQuery = z.strictObject({
  ...pageQuery,
  requirementId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
});
export const businessModuleOptions = z.strictObject({
  items: z.array(businessModule),
  total: z.number().int().nonnegative(),
  pageInfo: z.strictObject({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});
