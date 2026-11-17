import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { markdownSchema } from '../work-items/work-item.dto.js';
import type { CompleteMyTaskInput } from './developer-task.dto.js';
const literal = (value: string) => value.replace(/[\\`*_[\]{}()#+.!<>|~-]/g, '\\$&');
const status = { passed: '通过（客户端自报）', failed: '失败（客户端自报）', not_run: '未运行' };
/** All client-supplied text stays literal Markdown; it cannot add mentions or attachment references. */
export function completionRecord(input: CompleteMyTaskInput): string {
  const text = [
    '### 编码助手完成记录',
    `客户端（自报）：${literal(input.clientName)}`,
    '检查结果由客户端报告，未由 SpecFlow 执行或证明。',
    '#### 工作摘要',
    literal(input.summary),
    '#### 实际检查',
    ...(input.checks.length
      ? input.checks.map((check) =>
          [
            `- ${literal(check.name)}：${status[check.status]}`,
            ...(check.command ? [`  命令：${literal(check.command)}`] : []),
            `  结果：${literal(check.result)}`,
          ].join('\n'),
        )
      : ['未提供检查结果，不表示检查通过。']),
    '#### 未验证或未完成事项',
    ...(input.unverified.length
      ? input.unverified.map((item) => '- ' + literal(item))
      : ['客户端未提供此项；不代表已完成全部验收。']),
    '#### PRD 来源',
    ...(input.sources.length
      ? input.sources.map((source) => `- ${source.resourceId} / 内容版本 ${source.contentRevision}`)
      : ['本次未声明采用 PRD 正文。']),
    ...(input.links.length
      ? ['#### 提交 / PR 链接', ...input.links.map((url) => '- ' + literal(url))]
      : []),
  ].join('\n\n');
  if (!markdownSchema.safeParse(text).success)
    throw new BusinessError(
      400,
      commonErrorCodes.FIELD_VALIDATION,
      'Completion record exceeds the Markdown size limit.',
    );
  return text;
}
