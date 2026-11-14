import { RootTopic, Topic, Workbook } from 'xmind-generator';

const RIGHT_STRUCTURE_CLASS = 'org.xmind.ui.logic.right';

type ZipEntry = { name: string; data: Buffer };

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value >>> 0;
});

function crc32(data: Buffer) {
  let value = 0xffffffff;
  for (const byte of data) value = (value >>> 8) ^ (crcTable[(value ^ byte) & 0xff] ?? 0);
  return (value ^ 0xffffffff) >>> 0;
}

/** xmind-generator 1.0.1 emits only stored ZIP members, which lets us retain its
 * workbook construction while adding the XMind property its public builder omits. */
function readStoredZip(bytes: Buffer): ZipEntry[] {
  const entries: ZipEntry[] = [];
  let offset = 0;
  while (offset + 4 <= bytes.length && bytes.readUInt32LE(offset) === 0x04034b50) {
    if (offset + 30 > bytes.length) throw new Error('Invalid XMind ZIP local header.');
    const flags = bytes.readUInt16LE(offset + 6);
    const method = bytes.readUInt16LE(offset + 8);
    const compressedSize = bytes.readUInt32LE(offset + 18);
    const nameSize = bytes.readUInt16LE(offset + 26);
    const extraSize = bytes.readUInt16LE(offset + 28);
    if ((flags & 0x08) !== 0 || method !== 0) throw new Error('Unsupported XMind ZIP member.');
    const start = offset + 30 + nameSize + extraSize;
    const end = start + compressedSize;
    if (end > bytes.length) throw new Error('Invalid XMind ZIP member length.');
    entries.push({
      name: bytes.subarray(offset + 30, offset + 30 + nameSize).toString('utf8'),
      data: bytes.subarray(start, end),
    });
    offset = end;
  }
  return entries;
}

function storedZip(entries: readonly ZipEntry[]) {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const crc = crc32(entry.data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(entry.data.length, 18);
    header.writeUInt32LE(entry.data.length, 22);
    header.writeUInt16LE(name.length, 26);
    local.push(header, name, entry.data);

    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt32LE(crc, 16);
    directory.writeUInt32LE(entry.data.length, 20);
    directory.writeUInt32LE(entry.data.length, 24);
    directory.writeUInt16LE(name.length, 28);
    directory.writeUInt32LE(offset, 42);
    central.push(directory, name);
    offset += header.length + name.length + entry.data.length;
  }
  const centralBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, centralBytes, end]);
}

function rightStructuredArchive(bytes: Buffer) {
  const entries = readStoredZip(bytes);
  const content = entries.find((entry) => entry.name === 'content.json');
  if (!content) throw new Error('XMind archive is missing content.json.');
  const parsed: unknown = JSON.parse(content.data.toString('utf8'));
  if (!Array.isArray(parsed)) throw new Error('XMind content.json must contain sheets.');
  for (const sheet of parsed) {
    if (!sheet || typeof sheet !== 'object' || Array.isArray(sheet) || !('rootTopic' in sheet))
      throw new Error('XMind sheet is missing rootTopic.');
    const root = (sheet as Record<string, unknown>)['rootTopic'];
    if (!root || typeof root !== 'object' || Array.isArray(root))
      throw new Error('XMind sheet has an invalid rootTopic.');
    (root as Record<string, unknown>)['structureClass'] = RIGHT_STRUCTURE_CLASS;
  }
  content.data = Buffer.from(JSON.stringify(parsed), 'utf8');
  return storedZip(entries);
}
export type XmindCase = {
  code: string;
  title: string;
  moduleId: string | null;
  moduleName: string;
  priority: string;
  executionStatus: string;
  assignee: string;
  precondition: string | null;
  steps: { action: string; expected: string }[];
};
export async function xmindFile(title: string, cases: XmindCase[]): Promise<Buffer> {
  const groups = new Map<string, { name: string; cases: XmindCase[] }>();
  for (const item of cases) {
    const key = item.moduleId ?? 'unclassified';
    const group = groups.get(key) ?? { name: item.moduleName, cases: [] };
    group.cases.push(item);
    groups.set(key, group);
  }
  const status: Record<string, string> = { pending: '待测试', passed: '通过', failed: '失败' };
  const workbook = Workbook(
    RootTopic(title).children(
      [...groups.values()]
        .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
        .map((group) =>
          Topic(group.name)
            .labels(group.cases[0]?.moduleId == null ? ['未关联业务模块'] : [])
            .children(
              group.cases
                .sort((a, b) => a.code.localeCompare(b.code, 'zh-CN', { numeric: true }))
                .map((item) =>
                  Topic(`${item.code} ${item.title}`)
                    .labels([
                      item.priority,
                      status[item.executionStatus] ?? item.executionStatus,
                      ...(item.assignee ? [item.assignee] : []),
                    ])
                    .children([
                      ...(item.precondition?.trim()
                        ? [Topic('前置条件').children([Topic(item.precondition)])]
                        : []),
                      Topic('测试步骤').children(
                        item.steps.map((step, index) =>
                          Topic(`${index + 1}. ${step.action}`).children([
                            Topic(`预期：${step.expected}`),
                          ]),
                        ),
                      ),
                    ]),
                ),
            ),
        ),
    ),
  );
  return rightStructuredArchive(Buffer.from(await workbook.archive()));
}
