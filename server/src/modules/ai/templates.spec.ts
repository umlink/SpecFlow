import { describe, expect, it } from 'vitest';
import { modelInput } from './templates.js';
const variables = {
  requirement: 'source-unique',
  project: 'project-unique',
  linked_tasks: 'task-unique',
  documents: 'documents-unique',
  current_drafts: 'drafts-unique',
  history: 'history-unique',
  question: 'question-unique',
};
describe('required model context', () => {
  it('does not duplicate already-expanded business facts', () => {
    const input = modelInput(
      'breakdown',
      '{{requirement}} {{project}} {{linked_tasks}} {{documents}} {{current_drafts}} {{history}} {{question}}',
      variables,
    );
    expect(input).toBe(
      'source-unique project-unique task-unique documents-unique drafts-unique history-unique question-unique',
    );
  });
  it('injects omitted required context when a custom template references fewer variables', () => {
    const input = modelInput('breakdown', 'Custom {{requirement}}', variables);
    expect(input.match(/source-unique/g)).toHaveLength(1);
    expect(input).toContain('project-unique');
    expect(input).toContain('task-unique');
    expect(input).toContain('history-unique');
    expect(input).toContain('drafts-unique');
    expect(input).toContain('question-unique');
  });
});
