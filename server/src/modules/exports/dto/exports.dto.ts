import { z } from 'zod';
import { taskFilterQuery } from '../../tasks/dto/tasks.dto.js';
import { requirementQuery } from '../../requirements/dto/requirements.dto.js';
import { entriesQuerySchema } from '../../timesheets/dto/timesheets.dto.js';
import { defectQuery } from '../../defects/dto/defects.dto.js';
import { testCaseQuery } from '../../testing/dto/testing.dto.js';
// Keep the list's exact validation rules; limit controls batch size, never truncates exports.
const batch = { limit: z.coerce.number().int().min(1).max(100).default(100) };
export const testCaseExportQuery = testCaseQuery
  .safeExtend({ ...batch, requirementId: z.uuid() })
  .refine((q) => !q.cursor, 'Exports do not accept list cursors');
export const taskExportQuery = taskFilterQuery
  .safeExtend(batch)
  .refine((q) => !q.cursor, 'Excel exports do not accept list cursors')
  .refine((q) => !(q.unlinked && q.requirementId), 'Conflicting filters');
export const requirementExportQuery = requirementQuery
  .safeExtend(batch)
  .refine((q) => !q.cursor, 'Excel exports do not accept list cursors');
export const timeExportQuery = entriesQuerySchema
  .safeExtend(batch)
  .refine((q) => !q.cursor, 'Excel exports do not accept list cursors');
export const defectExportQuery = defectQuery
  .safeExtend(batch)
  .refine((q) => !q.cursor, 'Excel exports do not accept list cursors');
