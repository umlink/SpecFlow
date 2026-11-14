import ExcelJS from 'exceljs';
import { fromBufferPromise } from 'yauzl';
import type { Entry } from 'yauzl';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';

export type ImportedCase = {
  row: number;
  title: string | null;
  moduleName: string;
  assigneeName: string;
  priority: string;
  method: string;
  preconditionMd: string | null;
  steps: { action: string; expected: string }[];
  applicabilityMd: string | null;
  error?: string;
};

const maxZipEntries = 100;
const maxZipBytes = 10 * 1024 * 1024;
const maxRows = 500;
// 500 cases × 30 steps plus the fixed module/case/expectation branches.
const maxTopics = 33_000;
const maxTopicDepth = 16;
type XmindTopic = { title: string; labels?: string[]; children?: { attached?: XmindTopic[] } };
const xmindTopic: z.ZodType<XmindTopic> = z.lazy(() =>
  z.object({
    title: z.string(),
    labels: z.array(z.string()).optional(),
    children: z.object({ attached: z.array(xmindTopic).optional() }).optional(),
  }),
);
const xmindContent = z.array(z.object({ rootTopic: xmindTopic })).min(1);

export const importExcelHeaders = [
  '用例编号',
  '用例名称',
  '需求编号',
  '需求名称',
  '业务模块',
  '责任人',
  '优先级',
  '测试方式',
  '用例状态',
  '测试状态',
  '前置条件',
  '操作步骤',
  '预期结果',
  '适用范围',
  '创建时间',
  '更新时间',
] as const;

function value(cell: ExcelJS.Cell) {
  if (cell.type === ExcelJS.ValueType.Formula) {
    const result = cell.result;
    if (typeof result === 'string' || typeof result === 'number' || typeof result === 'boolean')
      return String(result);
    throw new Error(`单元格 ${cell.address} 的公式没有可用的缓存结果，请先在 Excel 中计算并保存。`);
  }
  return cell.text;
}

function zipBytes(bytes: Buffer) {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return Buffer.from(copy.buffer);
}

function nullable(value: string) {
  return value.trim() ? value : null;
}

function splitSteps(actions: string, expectations: string) {
  const split = (input: string) => {
    const numbered = /(?:^|\r?\n)\s*\d+[.、]\s+/.test(input);
    const lines = numbered ? input.split(/\r?\n(?=\s*\d+[.、]\s+)/) : input.split(/\r?\n/);
    return lines.map((item) => item.replace(/^\s*\d+[.、]\s*/, '').trim()).filter(Boolean);
  };
  const actionItems = split(actions);
  const expectedItems = split(expectations);
  if (!actionItems.length || actionItems.length !== expectedItems.length)
    throw new Error('操作步骤与预期结果必须逐条对应。');
  return actionItems.map((action, index) => ({ action, expected: expectedItems[index] ?? '' }));
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Check the complete untrusted topic tree iteratively before recursive Zod parsing. */
function assertXmindTree(value: unknown) {
  if (!Array.isArray(value)) throw new BusinessError(400, 'INVALID_FILE_TYPE');
  const stack: { topic: unknown; depth: number }[] = [];
  for (const sheet of value) {
    const root = record(sheet)?.rootTopic;
    stack.push({ topic: root, depth: 0 });
  }
  let count = 0;
  while (stack.length) {
    const item = stack.pop();
    if (!item || ++count > maxTopics || item.depth > maxTopicDepth)
      throw new BusinessError(413, 'FILE_TOO_LARGE', 'XMind 节点超过导入限制。');
    const topic = record(item.topic);
    if (!topic || typeof topic.title !== 'string')
      throw new BusinessError(400, 'INVALID_FILE_TYPE', 'XMind 主题格式不正确。');
    const attached = record(topic.children)?.attached;
    if (attached !== undefined) {
      if (!Array.isArray(attached))
        throw new BusinessError(400, 'INVALID_FILE_TYPE', 'XMind 子主题格式不正确。');
      for (const child of attached) stack.push({ topic: child, depth: item.depth + 1 });
    }
  }
}

async function inspectZip(bytes: Buffer, required?: string) {
  if (bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50)
    throw new BusinessError(400, 'INVALID_FILE_TYPE', '文件不是有效的 ZIP 格式。');
  let zip;
  try {
    zip = await fromBufferPromise(zipBytes(bytes), { lazyEntries: true, validateEntrySizes: true });
  } catch {
    throw new BusinessError(400, 'INVALID_FILE_TYPE', '文件不是有效的 ZIP 格式。');
  }
  const entries: Entry[] = [];
  let count = 0;
  let expandedBytes = 0;
  try {
    for await (const entry of zip.eachEntry()) {
      expandedBytes += entry.uncompressedSize;
      if (++count > maxZipEntries || expandedBytes > maxZipBytes)
        throw new BusinessError(413, 'FILE_TOO_LARGE', '压缩文件内容超过导入限制。');
      if (entry.fileName.includes('..') || entry.fileName.startsWith('/'))
        throw new BusinessError(400, 'INVALID_FILE_TYPE', '压缩文件包含非法路径。');
      entries.push(entry);
    }
  } finally {
    zip.close();
  }
  if (required && !entries.some((entry) => entry.fileName === required))
    throw new BusinessError(400, 'INVALID_FILE_TYPE', 'XMind 文件缺少 content.json。');
}

export async function parseExcelCases(bytes: Buffer): Promise<ImportedCase[]> {
  await inspectZip(bytes);
  const workbook = new ExcelJS.Workbook();
  try {
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    await workbook.xlsx.load(copy.buffer);
  } catch {
    throw new BusinessError(400, 'INVALID_FILE_TYPE', 'Excel 文件无法解析。');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new BusinessError(400, 'INVALID_FILE_TYPE', 'Excel 文件没有工作表。');
  if (sheet.rowCount > maxRows + 1 || sheet.columnCount > importExcelHeaders.length)
    throw new BusinessError(413, 'FILE_TOO_LARGE', 'Excel 行或列超过导入限制。');
  let header: string[];
  try {
    header = importExcelHeaders.map((_, index) => value(sheet.getRow(1).getCell(index + 1)));
  } catch {
    throw new BusinessError(400, 'INVALID_FILE_TYPE', 'Excel 表头包含无法读取的公式。');
  }
  if (importExcelHeaders.some((name, index) => header[index] !== name))
    throw new BusinessError(400, 'INVALID_FILE_TYPE', 'Excel 表头不符合测试用例导入模板。');
  const rows: ImportedCase[] = [];
  for (let number = 2; number <= sheet.rowCount; number++) {
    const row = sheet.getRow(number);
    let cells: string[];
    try {
      cells = importExcelHeaders.map((_, index) => value(row.getCell(index + 1)));
    } catch (error) {
      rows.push({
        row: number,
        title: null,
        moduleName: '',
        assigneeName: '',
        priority: '',
        method: '',
        preconditionMd: null,
        steps: [],
        applicabilityMd: null,
        error: error instanceof Error ? error.message : '单元格无法解析。',
      });
      continue;
    }
    if (cells.every((item) => !item.trim())) continue;
    try {
      rows.push({
        row: number,
        title: nullable(cells[1] ?? ''),
        moduleName: cells[4] ?? '',
        assigneeName: cells[5] ?? '',
        priority: cells[6] ?? '',
        method: cells[7] ?? '',
        preconditionMd: nullable(cells[10] ?? ''),
        steps: splitSteps(cells[11] ?? '', cells[12] ?? ''),
        applicabilityMd: nullable(cells[13] ?? ''),
      });
    } catch (error) {
      rows.push({
        row: number,
        title: nullable(cells[1] ?? ''),
        moduleName: cells[4] ?? '',
        assigneeName: cells[5] ?? '',
        priority: cells[6] ?? '',
        method: cells[7] ?? '',
        preconditionMd: nullable(cells[10] ?? ''),
        steps: [],
        applicabilityMd: nullable(cells[13] ?? ''),
        error: error instanceof Error ? error.message : '步骤格式错误',
      });
    }
  }
  return rows;
}

async function xmindContentJson(bytes: Buffer) {
  await inspectZip(bytes, 'content.json');
  const zip = await fromBufferPromise(zipBytes(bytes), {
    lazyEntries: true,
    validateEntrySizes: true,
  });
  try {
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName !== 'content.json') continue;
      const stream = await zip.openReadStreamPromise(entry);
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of stream) {
        if (!Buffer.isBuffer(chunk) || (size += chunk.length) > maxZipBytes)
          throw new BusinessError(413, 'FILE_TOO_LARGE', 'XMind 内容超过导入限制。');
        chunks.push(chunk);
      }
      let json: unknown;
      try {
        json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
      } catch {
        throw new BusinessError(400, 'INVALID_FILE_TYPE', 'XMind content.json 无法解析。');
      }
      assertXmindTree(json);
      try {
        return xmindContent.parse(json);
      } catch {
        throw new BusinessError(400, 'INVALID_FILE_TYPE', 'XMind content.json 无法解析。');
      }
    }
  } finally {
    zip.close();
  }
  throw new BusinessError(400, 'INVALID_FILE_TYPE', 'XMind 文件缺少 content.json。');
}

function children(topic: z.infer<typeof xmindTopic>) {
  return topic.children?.attached ?? [];
}

function child(topic: z.infer<typeof xmindTopic>, name: string) {
  return children(topic).find((item) => item.title === name);
}

export async function parseXmindCases(bytes: Buffer): Promise<ImportedCase[]> {
  const content = await xmindContentJson(bytes);
  const rows: ImportedCase[] = [];
  for (const sheet of content) {
    const root = sheet.rootTopic;
    for (const module of children(root)) {
      for (const caseTopic of children(module)) {
        const title =
          caseTopic.title.replace(/^[A-Za-z][A-Za-z0-9_-]{0,15}-C-[1-9]\d{0,9}\s+/, '').trim() ||
          null;
        const stepsTopic = child(caseTopic, '测试步骤');
        const steps = (stepsTopic ? children(stepsTopic) : []).map((step) => {
          const expected =
            children(step)[0]
              ?.title?.replace(/^预期：/, '')
              .trim() ?? '';
          return { action: step.title.replace(/^\s*\d+[.、]\s*/, '').trim(), expected };
        });
        const labels = caseTopic.labels ?? [];
        const preconditionTopic = child(caseTopic, '前置条件');
        rows.push({
          row: rows.length + 1,
          title,
          moduleName: module.labels?.includes('未关联业务模块') ? '' : module.title,
          assigneeName:
            labels.find(
              (label) => !['P0', 'P1', 'P2', 'P3', '待测试', '通过', '失败'].includes(label),
            ) ?? '',
          priority: labels.find((label) => ['P0', 'P1', 'P2', 'P3'].includes(label)) ?? 'P2',
          method: 'manual',
          preconditionMd: nullable(
            preconditionTopic ? (children(preconditionTopic)[0]?.title ?? '') : '',
          ),
          steps,
          applicabilityMd: null,
        });
        if (rows.length > maxRows)
          throw new BusinessError(413, 'FILE_TOO_LARGE', 'XMind 用例数超过导入限制。');
      }
    }
  }
  return rows;
}
