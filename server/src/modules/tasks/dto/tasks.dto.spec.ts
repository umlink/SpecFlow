import { describe, expect, it } from 'vitest';
import { taskQuery } from './tasks.dto.js';
import { taskExportQuery } from '../../exports/dto/exports.dto.js';

const requirementId = '00000000-0000-4000-8000-000000000020';

describe('task requirement filters', () => {
  it('parses unlinked and rejects it together with an explicit requirement', () => {
    const parsed = taskQuery.parse({ unlinked: 'true' });
    expect(parsed.unlinked).toBe(true);
    expect(parsed.requirementId).toBeUndefined();
    expect(taskQuery.safeParse({ unlinked: 'true', requirementId }).success).toBe(false);
    expect(taskQuery.safeParse({ unlinked: 'false', requirementId }).success).toBe(true);
    expect(taskQuery.safeParse({ requirementId }).success).toBe(true);
  });

  it('keeps the same conflict check for Excel exports', () => {
    expect(taskExportQuery.safeParse({ unlinked: 'true' }).success).toBe(true);
    expect(taskExportQuery.safeParse({ unlinked: 'true', requirementId }).success).toBe(false);
  });
});
