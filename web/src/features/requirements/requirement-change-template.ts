import { markdownReadDocument } from '@/components/business/markdown-read-document';
import type { RichDocument } from '@/lib/rich-text';

function dateTime(timezone: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(new Date())
    .replaceAll('/', '-');
}

/** Initial entries are editable; the server applies the same fallback for non-web writers. */
export function initialRequirementDescription(
  displayName: string,
  timezone: string,
): { markdown: string; document: RichDocument } {
  const markdown = [
    '| 时间 | 版本号 | 变更人 | 变更内容说明 |',
    '| --- | --- | --- | --- |',
    `| ${dateTime(timezone)} | v1.0 | ${displayName || '当前用户'} | 初始版本 |`,
    '',
  ].join('\n');
  return {
    markdown,
    document: {
      version: 1,
      content: markdownReadDocument(markdown, 'requirement-initial'),
    },
  };
}
