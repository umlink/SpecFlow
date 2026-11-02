import { describe, expect, it } from 'vitest';
import { paths } from './paths';
import { taskDialogPath, taskLinkInPlace, withoutTaskDialog } from './task-navigation';
import { withDetailReturn } from './detail-navigation';

describe('task dialog navigation', () => {
  it('preserves source filters and replaces the task when switching inside the dialog', () => {
    const source = '/organizations/t/search?q=login&type=task#results';
    const first = taskDialogPath('t', 'project-a', 'task-a', source);
    const next = taskDialogPath('t', 'project-b', 'task-b', first);
    expect(withoutTaskDialog(next)).toBe(source);
    expect(new URL(next, 'https://local.test').searchParams.getAll('taskId')).toEqual(['task-b']);
    expect(new URL(next, 'https://local.test').searchParams.get('taskProjectId')).toBe('project-b');
  });
  it('keeps old task links and return-aware callers on the source page', () => {
    const target = paths.task('t', 'p', 'task');
    const source = '/organizations/t/projects/p/requirements/r?tab=overview';
    expect(withDetailReturn(target, source)).toBe(taskLinkInPlace(target, source));
    expect(withoutTaskDialog(taskLinkInPlace(target, source))).toBe(source);
    expect(taskLinkInPlace('/organizations/t/notifications', source)).toBe(
      '/organizations/t/notifications',
    );
  });
  it.each(['https://outside.test', '//outside.test/x', '/organizations/other/workbench'])(
    'does not carry a task into an external or other tenant background: %s',
    (source) => {
      expect(withoutTaskDialog(taskDialogPath('t', 'p', 'task', source))).toBe(
        '/organizations/t/projects/p/tasks',
      );
    },
  );
});
