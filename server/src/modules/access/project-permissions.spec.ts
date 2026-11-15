import { describe, expect, it } from 'vitest';
import { isProjectManager } from './project-permissions.js';

describe('project management facts from an authorized scope', () => {
  it.each([
    ['owner', null, 'other', true],
    ['admin', null, 'other', true],
    ['member', 'leader', 'viewer', true],
    ['member', 'member', 'viewer', false],
    ['member', 'leader', 'other', false],
    ['member', null, 'viewer', false],
    ['member', 'member', 'other', false],
  ] as const)(
    'organization=%s, project role=%s, leader=%s',
    (role, projectRole, leaderId, expected) => {
      expect(
        isProjectManager(
          { userId: 'viewer' },
          {
            member: { role },
            project: { leaderId },
            projectMember: projectRole ? { role: projectRole } : null,
          },
        ),
      ).toBe(expected);
    },
  );
});
