import { projectDocuments, type RichDocument } from '../../common/rich-text/rich-text.js';

const headers = ['时间', '版本号', '变更人', '变更内容说明'];

/** Only creation uses this fallback; later edits remain entirely user maintained. */
export function withInitialChangeTable<
  T extends { descriptionMd?: string | null; documents?: Record<string, RichDocument | null> },
>(body: T, displayName: string, timezone: string, now = new Date()): T {
  const description = body.descriptionMd ?? '';
  const lines = description.trimStart().split(/\r?\n/);
  const cells = (line: string) =>
    line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());
  if (
    cells(lines[0] ?? '').join('|') === headers.join('|') &&
    cells(lines[1] ?? '').length === 4 &&
    cells(lines[1] ?? '').every((cell) => /^:?-{3,}:?$/.test(cell))
  )
    return body;

  const date = new Intl.DateTimeFormat('zh-CN', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(now)
    .replaceAll('/', '-');
  const values = [date, 'v1.0', displayName, '初始版本'];
  const escape = (value: string) =>
    value
      .replaceAll('\\', '\\\\')
      .replaceAll('|', '\\|')
      .replace(/[\r\n]+/g, ' ');
  const table = `| ${headers.join(' | ')} |\n| --- | --- | --- | --- |\n| ${values.map(escape).join(' | ')} |`;
  const document = body.documents?.descriptionMd;
  if (!document) return { ...body, descriptionMd: `${table}\n\n${description}` };

  const row = (items: string[], header: boolean) => ({
    type: 'tableRow',
    content: items.map((text) => ({
      type: header ? 'tableHeader' : 'tableCell',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    })),
  });
  const result = {
    ...body,
    documents: {
      ...body.documents,
      descriptionMd: {
        ...document,
        content: {
          ...document.content,
          content: [
            { type: 'table', content: [row(headers, true), row(values, false)] },
            ...(Array.isArray(document.content.content) ? document.content.content : []),
          ],
        },
      },
    },
  };
  return projectDocuments(result);
}
