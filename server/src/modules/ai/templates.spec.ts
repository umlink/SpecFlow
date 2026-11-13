import { describe, expect, it } from 'vitest';
import { modelInput, validateTemplate } from './templates.js';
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

describe('test-case three phases', () => {
  it('keeps the phase-specific server context in custom templates', () => {
    const input = modelInput(
      'test_case_increment_generation',
      '{{requirement}} {{impact_analysis}}',
      {
        requirement: 'requirement',
        documents: 'documents',
        business_modules: 'modules',
        existing_cases: 'cases',
        impact_analysis: 'impact',
      },
    );
    expect(input).toContain('impact');
    expect(input).toContain('documents');
    expect(input).toContain('modules');
    expect(input).toContain('cases');
  });

  it('rejects a removed baseline variable from the new test-case template', () => {
    expect(() => validateTemplate('test_case_generation', '{{baseline}}')).toThrow();
  });
});
