import { cleanupRequirementSources } from './support/requirement-cleanup.js';
import { fixtureCode } from './support/business-code.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { JwtService } from '@nestjs/jwt';
import { AppModule } from '../src/app.module.js';
import { CommentsModule } from '../src/modules/comments/comments.module.js';
import { CommentsService } from '../src/modules/comments/comments.service.js';
import { commentResponse, commentsResponse } from '../src/modules/comments/dto/comments.dto.js';
import { PrismaService } from '../src/infrastructure/database/prisma.service.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { newId } from '../src/common/utils/id.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import type { Actor } from '../src/modules/identity/actor.js';
import { AccessService } from '../src/modules/access/access.service.js';
import { testDatabase } from './support/database.js';

const db = testDatabase(),
  tenantId = newId(),
  leader = newId(),
  writer = newId(),
  mentioned = newId(),
  outside = newId();
const users = [leader, writer, mentioned, outside],
  tokens = new Map<string, string>(),
  actors = new Map<string, Actor>();
let app: NestFastifyApplication;
const files: string[] = [];
function actor(id = writer) {
  const result = actors.get(id);
  if (!result) throw new Error('Missing actor');
  return result;
}
async function project() {
  const id = newId();
  await db.projects.create({
    data: {
      id,
      tenantId,
      key: id.slice(-12),
      name: 'Comment tests',
      leaderId: leader,
      createdBy: leader,
    },
  });
  await db.projectMembers.createMany({
    data: [leader, writer, mentioned].map((userId) => ({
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
async function task(projectId: string) {
  const id = newId();
  await db.tasks.create({
    data: {
      code: fixtureCode('T'),
      id,
      tenantId,
      projectId,
      title: 'Private task',
      priority: 'P2',
      createdBy: leader,
      assigneeId: leader,
    },
  });
  return id;
}
function http(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  pid: string,
  path: string,
  payload?: object,
  userId = writer,
  key = newId(),
) {
  return app.inject({
    method,
    url: `/api/tenants/${tenantId}/projects/${pid}/comments${path}`,
    headers: { authorization: 'Bearer ' + tokens.get(userId), 'idempotency-key': key },
    ...(payload ? { payload } : {}),
  });
}
async function create(
  pid: string,
  tid: string,
  bodyMd = 'Comment',
  mentions: string[] = [],
  mountIds: string[] = [],
  key = newId(),
) {
  const result = await http(
    'POST',
    pid,
    '',
    { documentType: 'task', documentId: tid, bodyMd, mentions, attachments: { mountIds } },
    writer,
    key,
  );
  expect(result.statusCode, result.body).toBe(200);
  return commentResponse.parse(result.json<unknown>());
}
async function file(pid: string) {
  const id = newId();
  files.push(id);
  await db.attachments.create({
    data: {
      id,
      tenantId,
      projectId: pid,
      uploaderId: writer,
      storageKey: 'comments-tests/' + id,
      originalName: 'pixel.png',
      mimeType: 'image/png',
      sizeBytes: 68,
      uploadCompletedAt: new Date(),
      expiresAt: new Date(Date.now() + 86400000),
    },
  });
  return id;
}
beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule, CommentsModule] }).compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await setupApp(app);

  installEnvelopePayloadReader(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  await Promise.all([
    app.get(PrismaService).$queryRaw`SELECT SLEEP(0.1)`,
    app.get(PrismaService).$queryRaw`SELECT SLEEP(0.1)`,
  ]);
  const passwordHash = await app.get(AuthService).hashPassword('Comments-test-only-42!');
  await db.users.createMany({
    data: users.map((id) => ({
      id,
      email: id + '@comments.test',
      username: id,
      passwordHash,
      displayName: 'Comment person',
    })),
  });
  await db.tenants.create({
    data: {
      id: tenantId,
      name: 'Comments',
      slug: tenantId,
      status: 'active',
      ownerUserId: leader,
      activatedAt: new Date(),
    },
  });
  await db.tenantSettings.create({ data: { tenantId, notificationDefaults: {} } });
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
        userTokenVersion: 0,
        tokenHash: newId().replaceAll('-', '').padEnd(64, '0'),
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
  await db.$transaction(async (tx) => {
    await tx.jobs.deleteMany({
      where: {
        dedupeKey: {
          in: files.flatMap((id) => ['attachment.temp.' + id, 'attachment.delete.' + id]),
        },
      },
    });
    await tx.mentions.deleteMany({ where: { tenantId } });
    await tx.notifications.deleteMany({ where: { tenantId } });
    await tx.notificationPreferences.deleteMany({ where: { tenantId } });
    await tx.attachmentReferences.deleteMany({ where: { tenantId } });
    await tx.attachments.deleteMany({ where: { tenantId } });
    await tx.comments.deleteMany({ where: { tenantId } });
    await tx.tasks.deleteMany({ where: { tenantId } });
    await cleanupRequirementSources(tx, { tenantId });
    await tx.requirements.deleteMany({ where: { tenantId } });
    await tx.auditLogs.deleteMany({ where: { tenantId } });
    await tx.idempotencyKeys.deleteMany({ where: { tenantId } });
    await tx.projectMembers.deleteMany({ where: { tenantId } });
    await tx.projectMemberPeriods.deleteMany({ where: { tenantId } });
    await tx.projects.deleteMany({ where: { tenantId } });
    await tx.tenantSettings.deleteMany({ where: { tenantId } });
    await tx.tenantMembers.deleteMany({ where: { tenantId } });
    await tx.tenants.delete({ where: { id: tenantId } });
    await tx.refreshTokens.deleteMany({ where: { userId: { in: users } } });
    await tx.users.deleteMany({ where: { id: { in: users } } });
  });
  await db.$disconnect();
});
describe('comments/mentions real HTTP/MySQL', () => {
  it('creates once with source scope, exact list count and one mention-priority notification', async () => {
    const pid = await project(),
      tid = await task(pid),
      key = newId(),
      body = `Hello [@Leader](aiflow-user:${leader})`;
    const first = await create(pid, tid, body, [leader], [], key),
      again = await create(pid, tid, body, [leader], [], key);
    expect(again.id).toBe(first.id);
    const notices = await db.notifications.findMany({ where: { tenantId, documentId: first.id } });
    expect(notices).toHaveLength(1);
    expect(notices[0]?.type).toBe('mention');
    expect(notices[0]?.userId).toBe(leader);
    const list = await http('GET', pid, '?documentType=task&documentId=' + tid);
    expect(commentsResponse.parse(list.json<unknown>()).total).toBe(1);
    expect(
      (
        await http('POST', pid, '', {
          documentType: 'task',
          documentId: newId(),
          bodyMd: 'No source',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await http('GET', pid, '?documentType=task&documentId=' + tid, undefined, outside))
        .statusCode,
    ).toBe(404);
  });
  it('rejects arbitrary recipients, nonmembers and code-block mentions, including uppercase self references', async () => {
    const pid = await project(),
      tid = await task(pid);
    for (const body of [
      { bodyMd: 'Plain text', mentions: [mentioned] },
      { bodyMd: `[@Outside](aiflow-user:${outside})`, mentions: [outside] },
      { bodyMd: '```md\n' + `[@Code](aiflow-user:${mentioned})` + '\n```', mentions: [mentioned] },
    ])
      expect(
        (await http('POST', pid, '', { documentType: 'task', documentId: tid, ...body }))
          .statusCode,
      ).toBe(400);
    expect(await db.comments.count({ where: { projectId: pid } })).toBe(0);
    expect(await db.notifications.count({ where: { projectId: pid } })).toBe(0);
    const own = await create(pid, tid, `[@Self](aiflow-user:${writer.toUpperCase()})`, [
      writer.toUpperCase(),
    ]);
    expect(await db.notifications.count({ where: { documentId: own.id, userId: writer } })).toBe(0);
  });
  it('enforces author editing, PM deletion, versions and only new mentions on edit', async () => {
    const pid = await project(),
      tid = await task(pid),
      comment = await create(pid, tid, `[@Leader](aiflow-user:${leader})`, [leader]);
    expect(
      (await http('PATCH', pid, '/' + comment.id, { version: 0, bodyMd: 'Forged' }, leader))
        .statusCode,
    ).toBe(403);
    const body = `[@Leader](aiflow-user:${leader}) [@New](aiflow-user:${mentioned})`;
    const result = await http('PATCH', pid, '/' + comment.id, {
      version: 0,
      bodyMd: body,
      mentions: [leader, mentioned],
    });
    expect(result.statusCode, result.body).toBe(200);
    expect(
      await db.notifications.count({ where: { documentId: comment.id, userId: leader } }),
    ).toBe(1);
    expect(
      await db.notifications.count({
        where: { documentId: comment.id, userId: mentioned, type: 'mention' },
      }),
    ).toBe(1);
    expect(
      (await http('PATCH', pid, '/' + comment.id, { version: 0, bodyMd: 'Stale' })).statusCode,
    ).toBe(409);
    expect(
      (await http('DELETE', pid, '/' + comment.id + '?version=1', undefined, mentioned)).statusCode,
    ).toBe(403);
    const key = newId();
    expect(
      (await http('DELETE', pid, '/' + comment.id + '?version=1', undefined, leader, key))
        .statusCode,
    ).toBe(204);
    expect(
      (await http('DELETE', pid, '/' + comment.id + '?version=1', undefined, leader, key))
        .statusCode,
    ).toBe(204);
    const notices = await db.notifications.findMany({ where: { documentId: comment.id } });
    expect(
      notices.every(
        (n) => n.sourceDeletedAt !== null && n.titleSnapshot === null && n.bodySnapshot === null,
      ),
    ).toBe(true);
    expect(await db.mentions.count({ where: { commentId: comment.id } })).toBe(0);
  });
  it('arbitrates concurrent same-version edits with exactly one new mention notification', async () => {
    const pid = await project(),
      tid = await task(pid),
      comment = await create(pid, tid);
    const input = { version: 0, bodyMd: `[@New](aiflow-user:${mentioned})`, mentions: [mentioned] };
    const responses = await Promise.all([
      http('PATCH', pid, '/' + comment.id, input),
      http('PATCH', pid, '/' + comment.id, { ...input, bodyMd: input.bodyMd + ' other' }),
    ]);
    expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(
      await db.notifications.count({ where: { documentId: comment.id, userId: mentioned } }),
    ).toBe(1);
  });
  it('saves image and mount references atomically and preserves other comments on deletion', async () => {
    const pid = await project(),
      tid = await task(pid),
      image = await file(pid),
      a = await create(pid, tid, `![pixel](aiflow-attachment:${image})`, [], [image]),
      b = await create(pid, tid, 'Shared', [], [image]);
    expect(await db.attachmentReferences.count({ where: { attachmentId: image } })).toBe(3);
    const foreign = await file(await project());
    expect(
      (
        await http('POST', pid, '', {
          documentType: 'task',
          documentId: tid,
          bodyMd: 'Bad file',
          attachments: { mountIds: [foreign] },
        })
      ).statusCode,
    ).toBe(404);
    expect(await db.comments.count({ where: { projectId: pid, deletedAt: null } })).toBe(2);
    expect((await http('DELETE', pid, '/' + a.id + '?version=0')).statusCode).toBe(204);
    expect((await db.attachments.findUniqueOrThrow({ where: { id: image } })).status).toBe(
      'active',
    );
    expect(await db.attachmentReferences.count({ where: { attachmentId: image } })).toBe(1);
    expect((await http('DELETE', pid, '/' + b.id + '?version=0')).statusCode).toBe(204);
    expect((await db.attachments.findUniqueOrThrow({ where: { id: image } })).status).toBe(
      'deleted',
    );
    expect(await db.jobs.count({ where: { dedupeKey: 'attachment.delete.' + image } })).toBe(1);
  });
  it('soft-deletes 100 parent comments, mentions, references and notification bodies atomically', async () => {
    const pid = await project(),
      tid = await task(pid),
      image = await file(pid),
      ids = Array.from({ length: 100 }, () => newId());
    await db.comments.createMany({
      data: ids.map((id) => ({
        id,
        tenantId,
        projectId: pid,
        documentType: 'task',
        documentId: tid,
        authorId: writer,
        bodyMd: 'Bulk',
      })),
    });
    await db.mentions.createMany({
      data: ids.map((commentId) => ({
        id: newId(),
        tenantId,
        commentId,
        mentionedUserId: mentioned,
      })),
    });
    await db.notifications.createMany({
      data: ids.map((documentId) => ({
        id: newId(),
        tenantId,
        projectId: pid,
        userId: mentioned,
        type: 'mention',
        documentType: 'comment',
        documentId,
        titleSnapshot: 'Private comment',
        bodySnapshot: 'Private body',
        dedupeKey: documentId,
      })),
    });
    const first = ids[0];
    if (!first) throw new Error('Missing comment fixture');
    await db.attachments.update({ where: { id: image }, data: { status: 'active' } });
    await db.attachmentReferences.create({
      data: {
        id: newId(),
        tenantId,
        projectId: pid,
        attachmentId: image,
        documentType: 'comment',
        documentId: first,
        createdBy: writer,
      },
    });
    await db.$transaction(async (tx) => {
      await app.get(AccessService).project(actor(), tenantId, pid, { tx, write: true });
      await tx.$queryRaw`SELECT id FROM tasks WHERE id=${tid} AND project_id=${pid} FOR UPDATE`;
      await app.get(CommentsService).removeForDocument(tx, actor(), tenantId, pid, 'task', tid);
      await tx.tasks.delete({ where: { id: tid } });
    });
    expect(
      await db.comments.count({ where: { documentId: tid, deletedAt: { not: null }, version: 1 } }),
    ).toBe(100);
    expect(await db.mentions.count({ where: { commentId: { in: ids } } })).toBe(0);
    expect(
      await db.notifications.count({
        where: {
          documentId: { in: ids },
          sourceDeletedAt: { not: null },
          titleSnapshot: null,
          bodySnapshot: null,
        },
      }),
    ).toBe(100);
    expect((await db.attachments.findUniqueOrThrow({ where: { id: image } })).status).toBe(
      'deleted',
    );
    expect((await http('GET', pid, '?documentType=task&documentId=' + tid)).statusCode).toBe(404);
  });
  it('prevents a concurrent new comment from surviving physical parent deletion', async () => {
    const pid = await project(),
      tid = await task(pid);
    let entered: (() => void) | undefined, release: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
        entered = resolve;
      }),
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
    const deletion = db.$transaction(async (tx) => {
      await app.get(AccessService).project(actor(leader), tenantId, pid, { tx, write: true });
      await tx.$queryRaw`SELECT id FROM tasks WHERE id=${tid} FOR UPDATE`;
      entered?.();
      await gate;
      await app
        .get(CommentsService)
        .removeForDocument(tx, actor(leader), tenantId, pid, 'task', tid);
      await tx.tasks.delete({ where: { id: tid } });
    });
    await ready;
    const pending = http('POST', pid, '', {
      documentType: 'task',
      documentId: tid,
      bodyMd: 'Racing comment',
    });
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
    release?.();
    await deletion;
    expect((await pending).statusCode).toBe(404);
    expect(await db.comments.count({ where: { documentId: tid, deletedAt: null } })).toBe(0);
  });
  it('supports requirement sources and disabled mention preference without comment fallback', async () => {
    const pid = await project(),
      id = newId();
    await db.requirements.create({
      data: {
        code: fixtureCode('R'),
        id,
        tenantId,
        projectId: pid,
        title: 'Requirement source',
        priority: 'P2',
        createdBy: leader,
        assigneeId: leader,
      },
    });
    await db.notificationPreferences.create({
      data: { id: newId(), tenantId, userId: leader, type: 'mention', enabled: false },
    });
    const result = await http('POST', pid, '', {
      documentType: 'requirement',
      documentId: id,
      bodyMd: `[@Leader][person]\n\n[person]: aiflow-user:${leader}`,
      mentions: [leader],
    });
    expect(result.statusCode, result.body).toBe(200);
    const comment = commentResponse.parse(result.json<unknown>());
    expect(
      await db.notifications.count({ where: { documentId: comment.id, userId: leader } }),
    ).toBe(0);
    await db.$transaction(async (tx) => {
      await app.get(AccessService).project(actor(leader), tenantId, pid, { tx, write: true });
      await tx.$queryRaw`SELECT id FROM requirements WHERE id=${id} FOR UPDATE`;
      await app
        .get(CommentsService)
        .removeForDocument(tx, actor(leader), tenantId, pid, 'requirement', id);
      await cleanupRequirementSources(tx, { tenantId, projectId: pid, id });
      await tx.requirements.delete({ where: { id } });
    });
    expect(
      (await db.comments.findUniqueOrThrow({ where: { id: comment.id } })).deletedAt,
    ).not.toBeNull();
    await db.notificationPreferences.delete({
      where: { tenantId_userId_type: { tenantId, userId: leader, type: 'mention' } },
    });
  });
  it('preserves a reference committed after an older repeatable-read snapshot in parent deletion', async () => {
    const pid = await project(),
      a = await task(pid),
      b = await task(pid),
      image = await file(pid);
    await create(pid, a, 'Original', [], [image]);
    const other = await create(pid, b, 'Other');
    let entered: (() => void) | undefined, release: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
        entered = resolve;
      }),
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
    const deletion = db.$transaction(async (tx) => {
      await app.get(AccessService).project(actor(), tenantId, pid, { tx, write: true });
      await tx.tasks.findFirst({ where: { id: a } });
      entered?.();
      await gate;
      await tx.$queryRaw`SELECT id FROM tasks WHERE id=${a} FOR UPDATE`;
      await app.get(CommentsService).removeForDocument(tx, actor(), tenantId, pid, 'task', a);
      await tx.tasks.delete({ where: { id: a } });
    });
    await ready;
    try {
      const response = await http('PATCH', pid, '/' + other.id, {
        version: 0,
        attachments: { mountIds: [image] },
      });
      expect(response.statusCode, response.body).toBe(200);
    } finally {
      release?.();
    }
    await deletion;
    expect((await db.attachments.findUniqueOrThrow({ where: { id: image } })).status).toBe(
      'active',
    );
    expect(
      await db.attachmentReferences.count({ where: { attachmentId: image, documentId: other.id } }),
    ).toBe(1);
  });
  it('keeps archived sources readable but rejects mutations and strict foreign fields', async () => {
    const pid = await project(),
      tid = await task(pid),
      comment = await create(pid, tid);
    expect(
      (
        await http('PATCH', pid, '/' + comment.id, {
          version: 0,
          bodyMd: 'Injected',
          authorId: leader,
        })
      ).statusCode,
    ).toBe(400);
    await db.projects.update({ where: { id: pid }, data: { status: 'archived' } });
    expect((await http('GET', pid, '?documentType=task&documentId=' + tid)).statusCode).toBe(200);
    expect(
      (await http('PATCH', pid, '/' + comment.id, { version: 0, bodyMd: 'No' })).statusCode,
    ).toBe(409);
    expect((await http('DELETE', pid, '/' + comment.id + '?version=0')).statusCode).toBe(409);
    expect(
      (await http('POST', pid, '', { documentType: 'task', documentId: tid, bodyMd: 'No' }))
        .statusCode,
    ).toBe(409);
  });
});
