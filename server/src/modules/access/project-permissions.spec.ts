import { describe, expect, it } from 'vitest';
import { canGovernProject, isProjectManager } from './project-permissions.js';

describe('project management facts from an authorized scope', () => {
  it.each([
    ['owner', null, 'other', true],
    ['admin', null, 'other', true],
    ['member', 'leader', 'viewer', true],
    ['member', 'member', 'viewer', false],
    ['member', 'leader', 'other', false],
    ['member', null, 'viewer', false],
    ['member', 'member', 'other', false],
    ['member', 'admin', 'other', true],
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

it('separates delegated management from project governance', () => {
  const scope = {
    member: { role: 'member' },
    project: { leaderId: 'leader' },
    projectMember: { role: 'admin' },
  };
  expect(isProjectManager({ userId: 'admin' }, scope)).toBe(true);
  expect(canGovernProject({ userId: 'admin' }, scope)).toBe(false);
  expect(
    canGovernProject({ userId: 'leader' }, { ...scope, projectMember: { role: 'leader' } }),
  ).toBe(true);
  expect(canGovernProject({ userId: 'admin' }, { ...scope, member: { role: 'admin' } })).toBe(true);
});
