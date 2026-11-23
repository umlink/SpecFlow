import { cleanupRequirementSources } from './support/requirement-cleanup.js';
import { z } from 'zod';
import { fixtureCode } from './support/business-code.js';
import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { JwtService } from '@nestjs/jwt';
import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { BusinessError } from '../src/common/errors/business-error.js';
import { newId } from '../src/common/utils/id.js';
import { StorageProvider } from '../src/infrastructure/storage/storage.provider.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import type { Actor } from '../src/modules/identity/actor.js';
import { AccessService } from '../src/modules/access/access.service.js';
import { AttachmentsService } from '../src/modules/attachments/attachments.service.js';
import {
  attachmentSchema,
  attachmentListSchema,
} from '../src/modules/attachments/dto/attachments.dto.js';
import type { AttachmentDocument } from '../src/modules/attachments/attachment-document.js';
import { JobsService } from '../src/modules/jobs/jobs.service.js';
import { ProjectsService } from '../src/modules/projects/projects.service.js';
import { testDatabase } from './support/database.js';
import { FakeStorage } from './support/fake-storage.js';

// Small, uncompressed ZIP fixtures with real central-directory metadata (not a mocked parser).
function zip(entries: Record<string, string>) {
  const locals: Buffer[] = [],
    central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const filename = Buffer.from(name),
      data = Buffer.from(text);
    let crc = 0xffffffff;
    for (const byte of data) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(filename.length, 26);
    const row = Buffer.alloc(46);
    row.writeUInt32LE(0x02014b50);
    row.writeUInt16LE(20, 4);
    row.writeUInt16LE(20, 6);
    row.writeUInt32LE(crc, 16);
    row.writeUInt32LE(data.length, 20);
    row.writeUInt32LE(data.length, 24);
    row.writeUInt16LE(filename.length, 28);
    row.writeUInt32LE(offset, 42);
    locals.push(local, filename, data);
    central.push(row, filename);
    offset += local.length + filename.length + data.length;
  }
  const index = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, index, end]);
}
function cfb(ext: 'doc' | 'xls' | 'ppt') {
  const file = Buffer.alloc(2560),
    header = file.subarray(0, 512),
    fat = file.subarray(512, 1024),
    directory = file.subarray(1024, 1536),
    mini = file.subarray(2048);
  header.set(Buffer.from('d0cf11e0a1b11ae1', 'hex'));
  header.writeUInt16LE(3, 26);
  header.writeUInt16LE(0xfffe, 28);
  header.writeUInt16LE(9, 30);
  header.writeUInt16LE(6, 32);
  header.writeUInt32LE(1, 44);
  header.writeUInt32LE(1, 48);
  header.writeUInt32LE(4096, 56);
  header.writeUInt32LE(3, 60);
  header.writeUInt32LE(1, 64);
  header.writeUInt32LE(0xfffffffe, 68);
  for (let i = 76; i < 512; i += 4) header.writeUInt32LE(0xffffffff, i);
  header.writeUInt32LE(0, 76);
  fat.fill(255);
  fat.writeUInt32LE(0xfffffffd, 0);
  for (const i of [4, 8, 12]) fat.writeUInt32LE(0xfffffffe, i);
  const entry = (offset: number, name: string, type: number, start: number, size: number) => {
    const encoded = Buffer.from(name + '\0', 'utf16le');
    directory.set(encoded, offset);
    directory.writeUInt16LE(encoded.length, offset + 64);
    directory[offset + 66] = type;
    directory.writeUInt32LE(start, offset + 116);
    directory.writeBigUInt64LE(BigInt(size), offset + 120);
  };
  entry(0, 'Root Entry', 5, 2, 512);
  entry(
    128,
    ext === 'doc' ? 'WordDocument' : ext === 'xls' ? 'Workbook' : 'PowerPoint Document',
    2,
    0,
    64,
  );
  mini.fill(255);
  mini.writeUInt32LE(0xfffffffe, 0);
  if (ext === 'doc') file.writeUInt16LE(0xa5ec, 1536);
  else if (ext === 'xls') file.writeUInt16LE(0x0809, 1536);
  else file.writeUInt16LE(0x03e8, 1538);
  return file;
}

const cloud = new FakeStorage();
const db = testDatabase();
const users: string[] = [];
const projects: string[] = [];
const tokens = new Map<string, string>();
const actors = new Map<string, Actor>();
let app: NestFastifyApplication,
  tenantId: string,
  leader: string,
  uploader: string,
  member: string,
  outsider: string;
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDN8AAAAASUVORK5CYII=',
  'base64',
);
function actor(userId = uploader) {
  const value = actors.get(userId);
  if (!value) throw new Error('Missing actor fixture');
  return value;
}
function url(projectId: string, path: string) {
  return `/api/tenants/${tenantId}/projects/${projectId}${path}`;
}
function request(
  method: 'GET' | 'POST' | 'DELETE',
  projectId: string,
  path: string,
  userId = uploader,
) {
  return app.inject({
    method,
    url: url(projectId, path),
    headers: { authorization: 'Bearer ' + tokens.get(userId) },
  });
}
function upload(
  projectId: string,
  name = 'pixel.png',
  mime = 'image/png',
  content: Buffer = png,
  userId = uploader,
) {
  const boundary = 'boundary' + newId();
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${mime}\r\n\r\n`,
    ),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return app.inject({
    method: 'POST',
    url: url(projectId, '/attachments'),
    headers: {
      authorization: 'Bearer ' + tokens.get(userId),
      'content-type': 'multipart/form-data; boundary=' + boundary,
    },
    payload,
  });
}
async function attachment(projectId: string, name?: string, mime?: string, content?: Buffer) {
  const result = await upload(projectId, name, mime, content);
  expect(result.statusCode, result.body).toBe(200);
  return attachmentSchema.parse(result.json<unknown>());
}
async function project() {
  const id = newId();
  projects.push(id);
  await db.projects.create({
    data: {
      id,
      tenantId,
      key: 'A' + projects.length,
      name: 'Attachment fixture',
      leaderId: leader,
      createdBy: leader,
    },
  });
  await db.projectMembers.createMany({
    data: [leader, uploader, member].map((userId) => ({
      id: newId(),
      tenantId,
      projectId: id,
      userId,
      role: userId === leader ? 'leader' : 'member',
      joinedAt: new Date(),
    })),
  });
  return id;
}
async function document(projectId: string): Promise<AttachmentDocument> {
  const documentId = newId();
  await db.requirements.create({
    data: {
      code: fixtureCode('R'),
      id: documentId,
      tenantId,
      projectId,
      title: 'Source',
      priority: 'medium',
      createdBy: uploader,
    },
  });
  return { tenantId, projectId, documentType: 'requirement', documentId };
}
async function save(doc: AttachmentDocument, mountIds: string[], markdown = '', userId = uploader) {
  return db.$transaction(async (tx) => {
    await app
      .get(AccessService)
      .project(actor(userId), tenantId, doc.projectId, { tx, write: true });
    await tx.$queryRaw`SELECT id FROM requirements WHERE id=${doc.documentId} AND project_id=${doc.projectId} FOR UPDATE`;
    await app
      .get(AttachmentsService)
      .syncReferences(tx, actor(userId), doc, { mountIds, markdown });
    await tx.requirements.update({
      where: { id: doc.documentId },
      data: { descriptionMd: markdown, version: { increment: 1 } },
    });
  });
}
async function runJob(
  attachmentId: string,
  type: 'attachment_temp_cleanup' | 'attachment_delete_retry',
) {
  const key =
    (type === 'attachment_temp_cleanup' ? 'attachment.temp.' : 'attachment.delete.') + attachmentId;
  const job = await db.jobs.findUniqueOrThrow({ where: { dedupeKey: key } });
  const token = newId();
  await db.jobs.update({
    where: { id: job.id },
    data: { status: 'running', runToken: token, leaseExpiresAt: new Date(Date.now() + 60_000) },
  });
  const handler = app.get(AttachmentsService).handlers()[type];
  try {
    const commit = await handler.run(job.payloadJson, {
      id: job.id,
      runToken: token,
      signal: new AbortController().signal,
    });
    return await app
      .get(JobsService)
      .complete({ id: job.id, runToken: token }, commit ?? undefined);
  } catch (error) {
    await app.get(JobsService).fail({ id: job.id, runToken: token }, 'CLEANUP_FAILED');
    throw error;
  }
}

beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(StorageProvider)
    .useValue(cloud)
    .compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await setupApp(app);

  installEnvelopePayloadReader(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const passwordHash = await app.get(AuthService).hashPassword('Attachments-test-only-42!');
  leader = newId();
  uploader = newId();
  member = newId();
  outsider = newId();
  users.push(leader, uploader, member, outsider);
  await db.users.createMany({
    data: users.map((id) => ({
      id,
      email: id + '@attachments.test',
      username: id,
      passwordHash,
      displayName: 'Attachment test',
    })),
  });
  tenantId = newId();
  await db.tenants.create({
    data: {
      id: tenantId,
      name: 'Attachments test',
      slug: tenantId,
      status: 'active',
      ownerUserId: leader,
      activatedAt: new Date(),
    },
  });
  for (const userId of users) {
    await db.tenantMembers.create({
      data: {
        id: newId(),
        tenantId,
        userId,
        role: userId === leader ? 'owner' : 'member',
        joinedAt: new Date(),
      },
    });
    const sid = newId();
    await db.refreshTokens.create({
      data: {
        id: newId(),
        userId,
        familyId: sid,
        tokenHash: newId().replaceAll('-', '').padEnd(64, '0'),
        userTokenVersion: 0,
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    const token = await new JwtService().signAsync(
      { sub: userId, sid, tokenVersion: 0, tenantId },
      {
        secret: process.env.JWT_ACCESS_SECRET,
        algorithm: 'HS256',
        issuer: 'aiflow',
        audience: 'aiflow-web',
        expiresIn: 900,
      },
    );
    tokens.set(userId, token);
    actors.set(userId, await app.get(AuthService).authenticate(token));
  }
});
afterAll(async () => {
  await app?.close();
  if (tenantId)
    await db.$transaction(async (tx) => {
      const files = await tx.attachments.findMany({ where: { tenantId }, select: { id: true } });
      await tx.jobs.deleteMany({
        where: {
          dedupeKey: {
            in: files.flatMap((file) => [
              'attachment.temp.' + file.id,
              'attachment.delete.' + file.id,
            ]),
          },
        },
      });
      await tx.attachmentReferences.deleteMany({ where: { tenantId } });
      await tx.attachments.deleteMany({ where: { tenantId } });
      await tx.auditLogs.deleteMany({ where: { tenantId } });
      await tx.idempotencyKeys.deleteMany({ where: { tenantId } });
      await tx.comments.deleteMany({ where: { tenantId } });
      await tx.defectStatusHistories.deleteMany({ where: { tenantId } });
      await tx.defects.deleteMany({ where: { tenantId } });
      await tx.taskStatusHistory.deleteMany({ where: { tenantId } });
      await tx.tasks.deleteMany({ where: { tenantId } });
      await tx.businessCodeCounters.deleteMany({ where: { tenantId } });
      await cleanupRequirementSources(tx, { tenantId });
      await tx.requirements.deleteMany({ where: { tenantId } });
      await tx.projectMembers.deleteMany({ where: { tenantId } });
      await tx.projectMemberPeriods.deleteMany({ where: { tenantId } });
      await tx.projects.deleteMany({ where: { tenantId } });
      await tx.tenantMembers.deleteMany({ where: { tenantId } });
      await tx.tenantSettings.deleteMany({ where: { tenantId } });
      await tx.tenants.delete({ where: { id: tenantId } });
      await tx.refreshTokens.deleteMany({ where: { userId: { in: users } } });
      await tx.users.deleteMany({ where: { id: { in: users } } });
    });
  await db.$disconnect();
});

describe('attachments real Fastify/MySQL with only storage replaced', () => {
  it('saves 100 existing references within the 5s transaction budget without changing first activation or existing reference IDs', async () => {
    const pid = await project(),
      doc = await document(pid),
      other = await document(pid),
      ids = Array.from({ length: 100 }, () => newId()),
      activatedAt = new Date('2025-01-01T00:00:00Z');
    await db.attachments.createMany({
      data: ids.map((id) => ({
        id,
        tenantId,
        projectId: pid,
        uploaderId: uploader,
        storageKey: 'bulk-existing/' + id,
        originalName: 'pixel.png',
        mimeType: 'image/png',
        sizeBytes: 68,
        status: 'active',
        uploadCompletedAt: activatedAt,
        activatedAt,
      })),
    });
    await db.attachmentReferences.createMany({
      data: ids.map((attachmentId) => ({ id: newId(), ...doc, attachmentId, createdBy: uploader })),
    });
    const before = await db.attachments.findMany({
        where: { id: { in: ids } },
        select: { id: true, activatedAt: true, updatedAt: true },
        orderBy: { id: 'asc' },
      }),
      refs = await db.attachmentReferences.findMany({
        where: doc,
        select: { id: true },
        orderBy: { id: 'asc' },
      });
    let statements = 0;
    const testUrl = process.env.TEST_DATABASE_URL;
    if (!testUrl) throw new Error('Missing validated test database URL');
    const traced = new PrismaClient({
      datasourceUrl: testUrl,
      log: [{ level: 'query', emit: 'event' }],
    });
    traced.$on('query', () => statements++);
    const started = Date.now();
    try {
      await traced.$transaction(
        async (tx) => {
          await app.get(AccessService).project(actor(), tenantId, pid, { tx, write: true });
          await tx.$queryRaw`SELECT id FROM requirements WHERE id=${doc.documentId} FOR UPDATE`;
          await app
            .get(AttachmentsService)
            .syncReferences(tx, actor(), doc, { mountIds: ids, markdown: '' });
          await tx.requirements.update({
            where: { id: doc.documentId },
            data: { version: { increment: 1 } },
          });
        },
        { timeout: 5000, maxWait: 5000 },
      );
    } finally {
      await traced.$disconnect();
    }
    const elapsedMs = Date.now() - started;
    expect(statements).toBeLessThanOrEqual(25);
    expect(elapsedMs).toBeLessThan(5000);
    expect(
      await db.attachments.findMany({
        where: { id: { in: ids } },
        select: { id: true, activatedAt: true, updatedAt: true },
        orderBy: { id: 'asc' },
      }),
    ).toEqual(before);
    expect(
      await db.attachmentReferences.findMany({
        where: doc,
        select: { id: true },
        orderBy: { id: 'asc' },
      }),
    ).toEqual(refs);
    const first = ids[0];
    if (!first) throw new Error('Missing file fixture');
    await db.attachmentReferences.create({
      data: { id: newId(), ...other, attachmentId: first, createdBy: uploader },
    });
    await save(doc, []);
    expect(await db.attachments.count({ where: { id: { in: ids }, status: 'deleted' } })).toBe(99);
    expect((await db.attachments.findUniqueOrThrow({ where: { id: first } })).status).toBe(
      'active',
    );
    expect(
      await db.jobs.count({
        where: { dedupeKey: { in: ids.map((id) => 'attachment.delete.' + id) } },
      }),
    ).toBe(99);
    process.stdout.write(
      JSON.stringify({
        case: '100 active references',
        sqlOperations: statements,
        elapsedMs,
      }) + '\n',
    );
  });
  it('activates 100 completed temporary files in one transaction and atomically refuses an expired batch', async () => {
    const pid = await project(),
      doc = await document(pid),
      ids = Array.from({ length: 100 }, () => newId());
    await db.attachments.createMany({
      data: ids.map((id) => ({
        id,
        tenantId,
        projectId: pid,
        uploaderId: uploader,
        storageKey: 'bulk-temp/' + id,
        originalName: 'pixel.png',
        mimeType: 'image/png',
        sizeBytes: 68,
        uploadCompletedAt: new Date(),
        expiresAt: new Date(Date.now() + 86400000),
      })),
    });
    const started = Date.now();
    await db.$transaction(
      (tx) =>
        app
          .get(AttachmentsService)
          .syncReferences(tx, actor(), doc, { mountIds: ids, markdown: '' }),
      { timeout: 5000, maxWait: 5000 },
    );
    expect(Date.now() - started).toBeLessThan(5000);
    expect(
      await db.attachments.count({
        where: { id: { in: ids }, status: 'active', activatedAt: { not: null }, expiresAt: null },
      }),
    ).toBe(100);
    expect(await db.attachmentReferences.count({ where: { documentId: doc.documentId } })).toBe(
      100,
    );
    const expired = newId(),
      other = await document(pid);
    await db.attachments.create({
      data: {
        id: expired,
        tenantId,
        projectId: pid,
        uploaderId: uploader,
        storageKey: 'bulk-expired/' + expired,
        originalName: 'pixel.png',
        mimeType: 'image/png',
        sizeBytes: 68,
        uploadCompletedAt: new Date(),
        expiresAt: new Date(Date.now() - 1),
      },
    });
    await expect(save(other, [...ids.slice(0, 99), expired])).rejects.toBeInstanceOf(BusinessError);
    expect(await db.attachmentReferences.count({ where: { documentId: other.documentId } })).toBe(
      0,
    );
    expect(
      (await db.requirements.findUniqueOrThrow({ where: { id: other.documentId } })).version,
    ).toBe(0);
  });
  it('serializes temp binding against deletion without reviving a deleted file', async () => {
    const pid = await project(),
      doc = await document(pid),
      file = await attachment(pid);
    const outcomes = await Promise.allSettled([
      save(doc, [file.id]),
      app.get(AttachmentsService).delete(actor(), tenantId, pid, file.id),
    ]);
    expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const row = await db.attachments.findUniqueOrThrow({ where: { id: file.id } }),
      count = await db.attachmentReferences.count({ where: { attachmentId: file.id } });
    expect(row.status === 'active' ? count === 1 : row.status === 'deleted' && count === 0).toBe(
      true,
    );
  });
  it('contains an upstream read failure during final scope checking without an unhandled error or leaked slot', async () => {
    const pid = await project(),
      file = await attachment(pid);
    cloud.failRead = true;
    try {
      const result = await request('GET', pid, '/attachments/' + file.id + '/content');
      expect(result.statusCode, result.body).toBe(503);
      expect(result.body).not.toContain('Upstream read failed');
    } finally {
      cloud.failRead = false;
    }
    expect((await request('GET', pid, '/attachments/' + file.id + '/content')).statusCode).toBe(
      200,
    );
  });
  it('streams validated uploads with a durable intent, private proxy and uploader-only drafts', async () => {
    const pid = await project();
    const item = await attachment(pid);
    const row = await db.attachments.findUniqueOrThrow({ where: { id: item.id } });
    expect(row.uploadCompletedAt).not.toBeNull();
    expect(row.sha256).toHaveLength(64);
    expect(
      await db.jobs.count({
        where: { dedupeKey: 'attachment.temp.' + item.id, status: 'pending' },
      }),
    ).toBe(1);
    const content = await request('GET', pid, '/attachments/' + item.id + '/content');
    expect(content.statusCode, content.body).toBe(200);
    expect(content.rawPayload).toEqual(png);
    expect(content.headers['cache-control']).toBe('private, no-store');
    expect(content.headers.location).toBeUndefined();
    expect(
      (await request('GET', pid, '/attachments/' + item.id + '/content', member)).statusCode,
    ).toBe(404);
    expect(
      (await request('GET', pid, '/attachments/' + item.id + '/content', outsider)).statusCode,
    ).toBe(404);
    expect(
      (await request('GET', pid, '/attachments?documentType=requirement&documentId=' + newId()))
        .statusCode,
    ).toBe(404);
  });
  it('requires current scope and configuration and bounds actual bytes at exactly 20 MiB', async () => {
    const pid = await project();
    expect((await upload(pid, 'pixel.png', 'image/png', png, outsider)).statusCode).toBe(404);
    cloud.enabled = false;
    expect((await upload(pid)).statusCode).toBe(503);
    cloud.enabled = true;
    const text = Buffer.alloc(20 * 1024 * 1024, 0x61);
    const large = await attachment(pid, 'large.txt', 'text/plain', text);
    expect(large.sizeBytes).toBe(text.length);
    const tooLarge = await upload(
      pid,
      'large.txt',
      'text/plain',
      Buffer.concat([text, Buffer.from('x')]),
    );
    expect(tooLarge.statusCode, tooLarge.body).toBe(413);
    const download = await request('GET', pid, '/attachments/' + large.id + '/content');
    expect(download.headers['content-disposition']).toMatch(/^attachment;/u);
    expect(download.rawPayload.length).toBe(text.length);
  });
  it('rejects disguised files, binary text, truncated images and plain ZIPs without leaving spools or intents', async () => {
    const pid = await project();
    const before = (await readdir(tmpdir())).filter((x) => x.startsWith('krflow-upload-')).sort();
    for (const [name, mime, data] of [
      ['fake.png', 'image/png', Buffer.from('<svg><script/></svg>')],
      ['fake.txt', 'text/plain', Buffer.from([77, 90, 0, 0, 1])],
      ['fake.md', 'text/markdown', Buffer.from('<html>script</html>')],
      ['fake.png', 'image/png', png.subarray(0, png.length - 4)],
      ['fake.doc', 'application/msword', Buffer.from('WordDocument')],
      [
        'fake.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        Buffer.from('PK\x03\x04no office container'),
      ],
    ] as const)
      expect((await upload(pid, name, mime, data)).statusCode).toBe(400);
    expect(await db.attachments.count({ where: { projectId: pid } })).toBe(0);
    expect((await readdir(tmpdir())).filter((x) => x.startsWith('krflow-upload-')).sort()).toEqual(
      before,
    );
  });
  it('uploads common file formats with canonical MIME and forces archive downloads', async () => {
    const pid = await project();
    const content = zip({
      'documents/notes.txt': 'notes',
      'source/config.json': '{"enabled":true}',
    });
    const archive = await attachment(pid, 'bundle.zip', 'application/x-zip-compressed', content);
    expect(archive.mimeType).toBe('application/zip');
    const response = await request('GET', pid, '/attachments/' + archive.id + '/content');
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-disposition']).toMatch(/^attachment;/);
    expect(response.rawPayload).toEqual(content);
    await attachment(pid, 'config.json', 'application/json', Buffer.from('{"enabled":true}'));
    expect(
      (await upload(pid, 'fake.zip', 'application/zip', Buffer.from('not a ZIP'))).statusCode,
    ).toBe(400);
  });
  it('inspects bounded Office ZIP and legacy CFB containers and accepts UTF-8 CSV', async () => {
    const pid = await project();
    for (const [ext, main, kind, mime] of [
      [
        'docx',
        'word/document.xml',
        'wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ],
      [
        'xlsx',
        'xl/workbook.xml',
        'spreadsheetml.sheet',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ],
      [
        'pptx',
        'ppt/presentation.xml',
        'presentationml.presentation',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      ],
    ] as const) {
      const content = zip({
        '[Content_Types].xml': `<Types><Override PartName="/${main}" ContentType="application/vnd.openxmlformats-officedocument.${kind}.main+xml"/></Types>`,
        [main]: '<document/>',
      });
      await attachment(pid, 'office.' + ext, mime, content);
      expect(
        (await upload(pid, 'arbitrary.' + ext, mime, zip({ 'payload.txt': 'plain zip' })))
          .statusCode,
      ).toBe(400);
    }
    for (const [ext, mime] of [
      ['doc', 'application/msword'],
      ['xls', 'application/vnd.ms-excel'],
      ['ppt', 'application/vnd.ms-powerpoint'],
    ] as const)
      await attachment(pid, 'office.' + ext, mime, cfb(ext));
    expect(
      (await upload(pid, 'disguised.xls', 'application/vnd.ms-excel', cfb('doc'))).statusCode,
    ).toBe(400);
    await attachment(pid, '数据.csv', 'text/csv', Buffer.from('名称,值\n正常,1\n'));
    expect(
      (await upload(pid, 'invalid.txt', 'text/plain', Buffer.from([0xc3, 0x28]))).statusCode,
    ).toBe(400);
  });
  it('returns not found when unlinking a retired iteration attachment reference', async () => {
    const projectId = await project();
    const file = await attachment(projectId);
    const id = newId();
    await db.attachmentReferences.create({
      data: {
        id,
        tenantId,
        projectId,
        attachmentId: file.id,
        documentType: 'iteration',
        documentId: newId(),
        createdBy: uploader,
      },
    });

    const result = await request('DELETE', projectId, `/attachment-references/${id}?version=0`);
    expect(result.statusCode, result.body).toBe(404);
    expect(await db.attachmentReferences.count({ where: { id } })).toBe(1);
  });

  it('parses real markdown references, keeps independent bindings, blocks inline deletion and rejects foreign files', async () => {
    const pid = await project(),
      other = await project();
    const a = await document(pid),
      b = await document(pid),
      foreign = await document(other);
    const image = await attachment(pid);
    await save(a, [image.id], `![pixel](aiflow-attachment:${image.id})`);
    await save(b, [], `![pixel][p]\n\n[p]: aiflow-attachment:${image.id}`, member);
    expect(
      (await request('GET', pid, '/attachments/' + image.id + '/content', member)).statusCode,
    ).toBe(200);
    expect((await request('DELETE', pid, '/attachments/' + image.id)).statusCode).toBe(409);
    await expect(save(foreign, [], `![x](aiflow-attachment:${image.id})`)).rejects.toBeInstanceOf(
      BusinessError,
    );
    const listed = await request(
      'GET',
      pid,
      '/attachments?documentType=requirement&documentId=' + a.documentId,
    );
    const refs = attachmentListSchema.parse(listed.json<unknown>()).items;
    expect(refs).toHaveLength(1);
    expect(refs.every((ref) => ref.referenceType === 'mount')).toBe(true);
    const mount = refs[0];
    if (!mount) throw new Error('Missing independent attachment');
    const inline = await db.attachmentReferences.findFirstOrThrow({
      where: { documentId: a.documentId, attachmentId: image.id, referenceType: 'inline' },
    });
    expect(
      (await request('DELETE', pid, '/attachment-references/' + inline.id + '?version=1'))
        .statusCode,
    ).toBe(409);
    expect(
      (await request('DELETE', pid, '/attachment-references/' + mount.referenceId + '?version=0'))
        .statusCode,
    ).toBe(409);
    expect(
      (await request('DELETE', pid, '/attachment-references/' + mount.referenceId + '?version=1'))
        .statusCode,
    ).toBe(204);
    await save(
      a,
      [],
      '`![code](aiflow-attachment:' +
        image.id +
        ')`\n\n```md\n![code](aiflow-attachment:' +
        image.id +
        ')\n```',
    );
    expect(await db.attachmentReferences.count({ where: { attachmentId: image.id } })).toBe(1);
    expect((await db.attachments.findUniqueOrThrow({ where: { id: image.id } })).status).toBe(
      'active',
    );
    await save(b, [], '', member);
    expect((await request('GET', pid, '/attachments/' + image.id + '/content')).statusCode).toBe(
      404,
    );
    expect((await db.attachments.findUniqueOrThrow({ where: { id: image.id } })).status).toBe(
      'deleted',
    );
  });
  it('round-trips rich documents through task and defect creation and patch APIs', async () => {
    const pid = await project();
    await db.tenantSettings.upsert({
      where: { tenantId },
      update: {},
      create: { tenantId, notificationDefaults: {} },
    });
    const document = {
      version: 1,
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'canonical', marks: [{ type: 'bold' }] }],
          },
        ],
      },
    };
    for (const resource of ['tasks', 'defects']) {
      const created = await app.inject({
        method: 'POST',
        url: url(pid, '/' + resource),
        headers: { authorization: 'Bearer ' + tokens.get(uploader), 'idempotency-key': newId() },
        payload: {
          title: resource + ' rich documents',
          descriptionMd: 'forged',
          documents: { descriptionMd: document },
        },
      });
      expect(created.statusCode, JSON.stringify(created.json<unknown>())).toBe(200);
      const body = z.object({ id: z.string(), version: z.number() }).parse(created.json<unknown>());
      expect(created.json<unknown>()).toMatchObject({
        descriptionMd: '**canonical**',
        documents: { descriptionMd: document },
      });
      const patched = await app.inject({
        method: 'PATCH',
        url: url(pid, `/${resource}/${body.id}`),
        headers: { authorization: 'Bearer ' + tokens.get(uploader) },
        payload: { version: body.version, title: 'title only' },
      });
      expect(patched.statusCode).toBe(200);
      expect(patched.json<unknown>()).toMatchObject({ documents: { descriptionMd: document } });
    }
  });
  it('persists authoritative JSON with derived Markdown, guards references and clears stale JSON for legacy writes', async () => {
    const pid = await project(),
      doc = await document(pid);
    await db.requirements.update({ where: { id: doc.documentId }, data: { priority: 'P2' } });
    const file = await attachment(pid);
    const foreign = await attachment(await project());
    const linked = await attachment(pid, 'notes.md', 'text/markdown', Buffer.from('# Notes'));
    const source = (id: string) => ({
      version: 1,
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'JSON source', marks: [{ type: 'bold' }] },
              {
                type: 'image',
                attrs: { src: `aiflow-attachment:${id}`, width: 480, alt: 'screenshot' },
              },
              {
                type: 'text',
                text: 'notes.md',
                marks: [{ type: 'link', attrs: { href: `aiflow-attachment:${linked.id}` } }],
              },
            ],
          },
        ],
      },
    });
    const patch = (payload: Record<string, unknown>) =>
      app.inject({
        method: 'PATCH',
        url: url(pid, `/requirements/${doc.documentId}`),
        headers: { authorization: 'Bearer ' + tokens.get(uploader) },
        payload,
      });
    const denied = await patch({ version: 0, documents: { descriptionMd: source(foreign.id) } });
    expect(denied.statusCode).toBe(404);
    expect(
      (await db.requirements.findUniqueOrThrow({ where: { id: doc.documentId } })).version,
    ).toBe(0);
    const result = await patch({
      version: 0,
      descriptionMd: 'forged projection',
      documents: { descriptionMd: source(file.id) },
    });
    expect(result.statusCode).toBe(200);
    expect(result.json<unknown>()).toMatchObject({
      documents: { descriptionMd: source(file.id) },
    });
    const stored = await db.requirements.findUniqueOrThrow({ where: { id: doc.documentId } });
    expect(stored.documents).toEqual({ descriptionMd: source(file.id) });
    expect(stored.descriptionMd).not.toContain('forged');
    expect(stored.descriptionMd).toContain('**JSON source**');
    expect(
      await db.attachmentReferences.count({
        where: { attachmentId: file.id, referenceType: 'inline' },
      }),
    ).toBe(1);
    expect((await patch({ version: 0, descriptionMd: 'conflicting edit' })).statusCode).toBe(409);
    expect((await patch({ version: 1, title: 'renamed' })).statusCode).toBe(200);
    expect(
      (await db.requirements.findUniqueOrThrow({ where: { id: doc.documentId } })).documents,
    ).toEqual(stored.documents);
    expect((await patch({ version: 2, descriptionMd: 'legacy replacement' })).statusCode).toBe(200);
    const replaced = await db.requirements.findUniqueOrThrow({ where: { id: doc.documentId } });
    expect(replaced.documents).toEqual({});
    expect(replaced.descriptionMd).toBe('legacy replacement');
    expect(await db.attachmentReferences.count({ where: { attachmentId: file.id } })).toBe(0);
  });
  it('keeps body file links out of attachment lists and cleans up only after both references disappear', async () => {
    const pid = await project(),
      doc = await document(pid);
    const file = await attachment(pid, 'notes.md', 'text/markdown', Buffer.from('# Notes'));
    const body = `[资料](aiflow-attachment:${file.id})`;
    await save(doc, [], body);
    expect((await db.attachments.findUniqueOrThrow({ where: { id: file.id } })).status).toBe(
      'active',
    );
    const list = () =>
      request('GET', pid, '/attachments?documentType=requirement&documentId=' + doc.documentId);
    expect(attachmentListSchema.parse((await list()).json<unknown>()).items).toEqual([]);
    expect((await request('GET', pid, '/attachments/' + file.id + '/content')).statusCode).toBe(
      200,
    );
    const foreign = await document(await project());
    await expect(save(foreign, [], body)).rejects.toBeInstanceOf(BusinessError);
    await save(doc, [file.id], body);
    expect(attachmentListSchema.parse((await list()).json<unknown>()).items).toHaveLength(1);
    await save(doc, [], body);
    expect((await db.attachments.findUniqueOrThrow({ where: { id: file.id } })).status).toBe(
      'active',
    );
    await save(doc, [], '');
    expect((await db.attachments.findUniqueOrThrow({ where: { id: file.id } })).status).toBe(
      'deleted',
    );
    expect((await request('GET', pid, '/attachments/' + file.id + '/content')).statusCode).toBe(
      404,
    );
  });
  it('rolls back document and reference changes together and refuses nonimage inline content', async () => {
    const pid = await project(),
      doc = await document(pid);
    const text = await attachment(pid, 'notes.md', 'text/markdown', Buffer.from('# Notes'));
    await expect(save(doc, [], `![text](aiflow-attachment:${text.id})`)).rejects.toBeInstanceOf(
      BusinessError,
    );
    expect(
      (await db.requirements.findUniqueOrThrow({ where: { id: doc.documentId } })).version,
    ).toBe(0);
    expect(await db.attachmentReferences.count({ where: { attachmentId: text.id } })).toBe(0);
    await save(doc, [text.id]);
    expect((await db.attachments.findUniqueOrThrow({ where: { id: text.id } })).status).toBe(
      'active',
    );
  });
  it('immediately denies deleted content and durably retries physical deletion using the same Key', async () => {
    const pid = await project(),
      file = await attachment(pid);
    const row = await db.attachments.findUniqueOrThrow({ where: { id: file.id } });
    expect((await request('DELETE', pid, '/attachments/' + file.id, member)).statusCode).toBe(403);
    expect((await request('DELETE', pid, '/attachments/' + file.id)).statusCode).toBe(204);
    expect((await request('GET', pid, '/attachments/' + file.id + '/content')).statusCode).toBe(
      404,
    );
    cloud.failDelete = true;
    await expect(runJob(file.id, 'attachment_delete_retry')).rejects.toBeInstanceOf(BusinessError);
    cloud.failDelete = false;
    expect(cloud.objects.has(row.storageKey)).toBe(true);
    expect(await runJob(file.id, 'attachment_delete_retry')).toBe(true);
    expect(cloud.objects.has(row.storageKey)).toBe(false);
    expect(
      (await db.attachments.findUniqueOrThrow({ where: { id: file.id } })).cleanedAt,
    ).not.toBeNull();
    expect(await runJob(file.id, 'attachment_delete_retry')).toBe(true);
  });
  it('rolls back cleanup metadata when the job lease token was replaced', async () => {
    const pid = await project(),
      file = await attachment(pid);
    await request('DELETE', pid, '/attachments/' + file.id);
    const job = await db.jobs.findUniqueOrThrow({
        where: { dedupeKey: 'attachment.delete.' + file.id },
      }),
      old = newId();
    await db.jobs.update({
      where: { id: job.id },
      data: { status: 'running', runToken: old, leaseExpiresAt: new Date(Date.now() + 60000) },
    });
    const commit = await app
      .get(AttachmentsService)
      .handlers()
      .attachment_delete_retry.run(job.payloadJson, {
        id: job.id,
        runToken: old,
        signal: new AbortController().signal,
      });
    await db.jobs.update({ where: { id: job.id }, data: { runToken: newId() } });
    expect(
      await app.get(JobsService).complete({ id: job.id, runToken: old }, commit ?? undefined),
    ).toBe(false);
    expect(
      (await db.attachments.findUniqueOrThrow({ where: { id: file.id } })).cleanedAt,
    ).toBeNull();
    expect(await runJob(file.id, 'attachment_delete_retry')).toBe(true);
  });
  it('arbitrates expiry cleanup against saving and keeps active multi-document content', async () => {
    const pid = await project(),
      doc = await document(pid);
    const file = await attachment(pid);
    await db.attachments.update({
      where: { id: file.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const results = await Promise.allSettled([
      save(doc, [file.id]),
      runJob(file.id, 'attachment_temp_cleanup'),
    ]);
    expect(results[0]?.status).toBe('rejected');
    expect((await db.attachments.findUniqueOrThrow({ where: { id: file.id } })).status).toBe(
      'deleted',
    );
    const active = await attachment(pid);
    await save(doc, [active.id]);
    expect(await runJob(active.id, 'attachment_temp_cleanup')).toBe(true);
    expect((await request('GET', pid, '/attachments/' + active.id + '/content')).statusCode).toBe(
      200,
    );
  });
  it('never revives an invalidated intent after early absent cleanup, restore and late cloud success', async () => {
    const pid = await project();
    let finish: (() => void) | undefined, started: ((key: string) => void) | undefined;
    cloud.pause = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const entered = new Promise<string>((resolve) => {
      started = resolve;
    });
    let startedCount = 0,
      saturatedResolve: (() => void) | undefined;
    const saturated = new Promise<void>((resolve) => {
      saturatedResolve = resolve;
    });
    cloud.started = (key) => {
      started?.(key);
      if (++startedCount === 4) saturatedResolve?.();
    };
    const pending = upload(pid);
    const otherUploads: Array<ReturnType<typeof upload>> = [];
    try {
      const key = await entered;
      const row = await db.attachments.findUniqueOrThrow({ where: { storageKey: key } });
      expect(row.uploadCompletedAt).toBeNull();
      // Four uploads are allowed per tenant; saturate them before checking rejection.
      otherUploads.push(upload(pid), upload(pid), upload(pid));
      await saturated;
      expect((await upload(pid)).statusCode).toBe(429);
      await app.get(ProjectsService).lifecycle(actor(leader), tenantId, pid, 0, 'archive', newId());
      expect((await db.attachments.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(
        'deleted',
      );
      await expect(runJob(row.id, 'attachment_temp_cleanup')).rejects.toBeInstanceOf(BusinessError);
      expect(
        (await db.jobs.findUniqueOrThrow({ where: { dedupeKey: 'attachment.temp.' + row.id } }))
          .status,
      ).toBe('pending');
      await app.get(ProjectsService).lifecycle(actor(leader), tenantId, pid, 1, 'restore', newId());
      finish?.();
      const response = await pending;
      expect(response.statusCode, response.body).toBe(409);
      expect(response.json<{ code: number }>().code).toBe(errorCodeNumbers.UPLOAD_INVALIDATED);
      expect((await db.attachments.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(
        'deleted',
      );
      expect((await request('GET', pid, '/attachments/' + row.id + '/content')).statusCode).toBe(
        404,
      );
      // The late successful SDK response reopens a durable delete even after the early absence.
      await db.attachments.update({
        where: { id: row.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      expect(await runJob(row.id, 'attachment_delete_retry')).toBe(true);
      expect(cloud.objects.has(key)).toBe(false);
    } finally {
      finish?.();
      cloud.pause = undefined;
      cloud.started = undefined;
      await Promise.all([pending, ...otherUploads]);
    }
  });
  it('retains failure compensation and rejects orphaned source content after its document disappears', async () => {
    const pid = await project();
    cloud.failUpload = true;
    expect((await upload(pid)).statusCode).toBe(503);
    cloud.failUpload = false;
    const failed = await db.attachments.findFirstOrThrow({ where: { projectId: pid } });
    expect(failed.status).toBe('deleted');
    expect(
      await db.jobs.count({
        where: {
          dedupeKey: { in: ['attachment.temp.' + failed.id, 'attachment.delete.' + failed.id] },
        },
      }),
    ).toBe(2);
    const doc = await document(pid),
      image = await attachment(pid);
    await save(doc, [image.id]);
    await db.$transaction(async (tx) => {
      await cleanupRequirementSources(tx, { tenantId, projectId: pid, id: doc.documentId });
      await tx.requirements.delete({ where: { id: doc.documentId } });
    });
    expect((await request('GET', pid, '/attachments/' + image.id + '/content')).statusCode).toBe(
      404,
    );
    expect(
      (
        await request(
          'GET',
          pid,
          '/attachments?documentType=requirement&documentId=' + doc.documentId,
        )
      ).statusCode,
    ).toBe(404);
  });
  it('uses current membership, preserves other documents on source deletion and freezes archived writes', async () => {
    const pid = await project(),
      a = await document(pid),
      b = await document(pid),
      image = await attachment(pid);
    await save(a, [image.id]);
    await save(b, [image.id], '', member);
    await db.$transaction(async (tx) => {
      await app.get(AccessService).project(actor(), tenantId, pid, { tx, write: true });
      await tx.$queryRaw`SELECT id FROM requirements WHERE id=${a.documentId} FOR UPDATE`;
      await app.get(AttachmentsService).removeDocumentReferences(tx, actor(), a);
      await cleanupRequirementSources(tx, { tenantId, projectId: pid, id: a.documentId });
      await tx.requirements.delete({ where: { id: a.documentId } });
    });
    expect(await db.attachmentReferences.count({ where: { attachmentId: image.id } })).toBe(1);
    await app.get(ProjectsService).remove(actor(leader), tenantId, pid, member, false, newId());
    expect(
      (await request('GET', pid, '/attachments/' + image.id + '/content', member)).statusCode,
    ).toBe(404);
    await app.get(ProjectsService).lifecycle(actor(leader), tenantId, pid, 0, 'archive', newId());
    expect((await request('GET', pid, '/attachments/' + image.id + '/content')).statusCode).toBe(
      200,
    );
    expect((await request('DELETE', pid, '/attachments/' + image.id)).statusCode).toBe(409);
    expect((await upload(pid)).statusCode).toBe(409);
  });
});
