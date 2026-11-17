import { BusinessError } from '../../common/errors/business-error.js';
import { describe, expect, it } from 'vitest';
import { completeMyTaskInput, updateMyTaskInput } from './developer-task.dto.js';
import { completionRecord } from './completion-record.js';
import { mentionIds } from '../comments/mention-ids.js';
import { inlineAttachmentIds } from '../attachments/markdown-references.js';
const id = '01900000-0000-7000-8000-000000000001';
const base = { projectId: id, taskId: id, expectedVersion: 0, idempotencyKey: 'one-request' };
describe('developer task input and completion records', () => {
  it('does not turn client text into mentions, attachment references or HTML', () => {
    const input = completeMyTaskInput.parse({
      ...base,
      summary: `[@member](aiflow-user:${id}) ![image](aiflow-attachment:${id}) <script>bad()</script>`,
      checks: [{ name: 'unverified', status: 'not_run', result: 'Not executed' }],
    });
    const body = completionRecord(input);
    expect(mentionIds(body)).toEqual([]);
    expect(inlineAttachmentIds(body)).toEqual([]);
    expect(body).not.toContain('<script>');
    expect(body).toContain('未运行');
    expect(body).toContain('未由 SpecFlow 执行或证明');
  });
  it('records omitted checks as unreported, without inventing a passing result', () => {
    const body = completionRecord(
      completeMyTaskInput.parse({ ...base, summary: 'Documentation update' }),
    );
    expect(body).toContain('未提供检查结果，不表示检查通过');
    expect(body).not.toContain('通过（客户端自报）');
  });
  it('bounds the fully escaped UTF-8 record, not only per-field character counts', () => {
    const input = completeMyTaskInput.parse({
      ...base,
      summary: '中'.repeat(4000),
      checks: Array.from({ length: 20 }, () => ({
        name: 'check',
        command: '文'.repeat(1000),
        status: 'passed',
        result: '字'.repeat(1000),
      })),
    });
    expect(() => completionRecord(input)).toThrow(BusinessError);
  });
  it('rejects confirmation flags, unauthorized state targets, duplicate sources and executable links', () => {
    expect(updateMyTaskInput.safeParse({ ...base, to: 'done' }).success).toBe(false);
    expect(updateMyTaskInput.safeParse({ ...base, to: 'blocked' }).success).toBe(false);
    expect(
      completeMyTaskInput.safeParse({ ...base, summary: 'done', confirmed: true }).success,
    ).toBe(false);
    expect(
      completeMyTaskInput.safeParse({ ...base, summary: 'done', links: ['javascript:alert(1)'] })
        .success,
    ).toBe(false);
    expect(
      completeMyTaskInput.safeParse({
        ...base,
        summary: 'done',
        links: ['https://user:password@example.com/path'],
      }).success,
    ).toBe(false);
    expect(
      completeMyTaskInput.safeParse({
        ...base,
        summary: 'done',
        sources: [
          { resourceId: id, contentRevision: 1 },
          { resourceId: id, contentRevision: 1 },
        ],
      }).success,
    ).toBe(false);
  });
});
