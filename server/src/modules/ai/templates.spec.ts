import { describe, expect, it } from 'vitest';
import { modelInput } from './templates.js';
describe('required model context', () => {
  it('does not duplicate already-expanded business facts', () => {
    const input = modelInput(
      'breakdown',
      '{{requirement}} {{project}} {{linked_tasks}} {{documents}}',
      {
        requirement: 'source-unique',
        project: 'project-unique',
        linked_tasks: 'task-unique',
        documents: 'documents-unique',
      },
    );
    expect(input).toBe('source-unique project-unique task-unique documents-unique');
  });
  it('injects omitted required context when a custom template references fewer variables', () => {
    const input = modelInput('breakdown', 'Custom {{requirement}}', {
      requirement: 'source-unique',
      project: 'project-unique',
      linked_tasks: 'task-unique',
      documents: 'documents-unique',
    });
    expect(input.match(/source-unique/g)).toHaveLength(1);
    expect(input).toContain('project-unique');
    expect(input).toContain('task-unique');
  });
});
