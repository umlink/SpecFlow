import { cleanupRequirementSources } from './support/requirement-cleanup.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'node:crypto';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { validateEnvironment } from '../src/config/environment.js';
import { newId } from '../src/common/utils/id.js';
import { StorageProvider } from '../src/infrastructure/storage/storage.provider.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { ProjectsService } from '../src/modules/projects/projects.service.js';
import {
  resourceMutation,
  resourceTree,
  previewTicket,
  resourceMarkdown,
} from '../src/modules/requirements/dto/requirement-resources.dto.js';
import { attachmentSchema } from '../src/modules/attachments/dto/attachments.dto.js';
import { FakeStorage } from './support/fake-storage.js';
import { testDatabase } from './support/database.js';
import { fixtureCode } from './support/business-code.js';
import { installEnvelopePayloadReader } from './support/envelope.js';

const db = testDatabase(),
  cloud = new FakeStorage(),
  tenantId = newId(),
  projectId = newId(),
  users = [newId(), newId(), newId()];
const owner = users[0] ?? '',
  member = users[1] ?? '',
  outsider = users[2] ?? '';
const tokens = new Map<string, string>();
let app: NestFastifyApplication;
const prefix = `/api/tenants/${tenantId}/projects/${projectId}`;
function headers(user = owner) {
  return { authorization: 'Bearer ' + tokens.get(user), 'idempotency-key': newId() };
}
async function req() {
  const id = newId();
  await db.requirements.create({
    data: {
      id,
      tenantId,
      projectId,
      code: fixtureCode('R'),
      title: 'Requirement fixture',
      descriptionMd: '简要说明',
      acceptanceCriteriaMd:
        'AC_PROVIDER_SENTINEL: reject invalid input. ![private](https://acceptance-private.example.test/image.png)',
      priority: 'P2',
      createdBy: owner,
    },
  });
  return id;
}
async function upload(
  rid: string,
  category: 'prd' | 'prototype',
  body = '# PRD\n\nDetails',
  user = owner,
) {
  const boundary = 'resource-boundary',
    name = category === 'prd' ? 'test.md' : 'test.html',
    mime = category === 'prd' ? 'text/markdown' : 'text/html';
  const response = await app.inject({
    method: 'POST',
    url: `${prefix}/requirements/${rid}/resource-uploads?category=${category}`,
    headers: { ...headers(user), 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${mime}\r\n\r\n${body}\r\n--${boundary}--\r\n`,
    ),
  });
  expect(response.statusCode, response.body).toBe(200);
  return attachmentSchema.parse(response.json<unknown>());
}
async function tree(rid: string, category: 'prd' | 'prototype' = 'prd', user = owner) {
  const response = await app.inject({
    method: 'GET',
    url: `${prefix}/requirements/${rid}/resources?category=${category}`,
    headers: headers(user),
  });
  expect(response.statusCode, response.body).toBe(200);
  expect(response.headers['cache-control']).toBe('private, no-store');
  return resourceTree.parse(response.json<unknown>());
}
async function file(
  rid: string,
  category: 'prd' | 'prototype' = 'prd',
  body?: string,
  name?: string,
) {
  const attachment = await upload(rid, category, body);
  const current = await tree(rid, category);
  const response = await app.inject({
    method: 'POST',
    url: `${prefix}/requirements/${rid}/resources`,
    headers: headers(),
    payload: {
      category,
      nodeType: 'file',
      name: name ?? (category === 'prd' ? 'PRD' : 'HTML'),
      attachmentId: attachment.id,
      treeVersion: current.treeVersion,
    },
  });
  expect(response.statusCode, response.body).toBe(200);
  const result = resourceMutation.parse(response.json<unknown>());
  const node = (await tree(rid, category)).items.find((node) => node.id === result.node.id);
  if (!node) throw new Error('Missing persisted resource');
  return { ...result, node };
}

beforeAll(async () => {
  const values = {
    ...validateEnvironment(process.env),
    REQUIREMENT_PREVIEW_ORIGIN: 'http://127.0.0.1:5174',
  };
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(StorageProvider)
    .useValue(cloud)
    .overrideProvider(ConfigService)
    .useValue(new ConfigService(values))
    .compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await setupApp(app);
  installEnvelopePayloadReader(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  await db.users.createMany({
    data: users.map((id) => ({
      id,
      email: id + '@resources.test',
      username: id,
      displayName: 'Resource fixture',
      passwordHash: 'unused-fixture-hash',
    })),
  });
  await db.tenants.create({
    data: {
      id: tenantId,
      name: 'Resource fixture',
      slug: tenantId,
      status: 'active',
      ownerUserId: owner,
      activatedAt: new Date(),
    },
  });
  await db.tenantSettings.create({
    data: { tenantId, notificationDefaults: {} },
  });
  await db.projects.create({
    data: {
      id: projectId,
      tenantId,
      key: 'RR' + tenantId.slice(-6),
      name: 'Resource fixture',
      leaderId: owner,
      createdBy: owner,
    },
  });
  for (const id of users) {
    await db.tenantMembers.create({
      data: {
        id: newId(),
        tenantId,
        userId: id,
        role: id === owner ? 'owner' : 'member',
        joinedAt: new Date(),
      },
    });
    if (id !== outsider)
      await db.projectMembers.create({
        data: {
          id: newId(),
          tenantId,
          projectId,
          userId: id,
          role: id === owner ? 'leader' : 'member',
          joinedAt: new Date(),
        },
      });
    const sid = newId();
    await db.refreshTokens.create({
      data: {
        id: newId(),
        userId: id,
        familyId: sid,
        tokenHash: randomBytes(32).toString('hex'),
        userTokenVersion: 0,
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    tokens.set(
      id,
      await new JwtService().signAsync(
        { sub: id, sid, tokenVersion: 0, tenantId },
        {
          secret: process.env.JWT_ACCESS_SECRET,
          algorithm: 'HS256',
          issuer: 'aiflow',
          audience: 'aiflow-web',
          expiresIn: 900,
        },
      ),
    );
  }
});
afterAll(async () => {
  await app?.close();
  await db.$transaction(
    async (tx) => {
      const files = await tx.attachments.findMany({ where: { tenantId }, select: { id: true } });
      await tx.jobs.deleteMany({
        where: {
          dedupeKey: {
            in: files.flatMap((f) => ['attachment.temp.' + f.id, 'attachment.delete.' + f.id]),
          },
        },
      });
      await tx.requirementPreviewTickets.deleteMany({ where: { tenantId } });
      await tx.attachmentReferences.deleteMany({ where: { tenantId } });
      await tx.requirementResources.deleteMany({ where: { tenantId } });
      await tx.attachments.deleteMany({ where: { tenantId } });
      await tx.idempotencyKeys.deleteMany({ where: { tenantId } });
      await tx.auditLogs.deleteMany({ where: { tenantId } });
      await tx.notifications.deleteMany({ where: { tenantId } });
      await tx.taskStatusHistory.deleteMany({ where: { tenantId } });
      await tx.iterationScopeEvents.deleteMany({ where: { tenantId } });
      await tx.tasks.deleteMany({ where: { tenantId } });
      await cleanupRequirementSources(tx, { tenantId });
      await tx.requirements.deleteMany({ where: { tenantId } });
      await tx.projectMembers.deleteMany({ where: { tenantId } });
      await tx.projects.deleteMany({ where: { tenantId } });
      await tx.tenantSettings.deleteMany({ where: { tenantId } });
      await tx.tenantMembers.deleteMany({ where: { tenantId } });
      await tx.tenants.deleteMany({ where: { id: tenantId } });
      await tx.refreshTokens.deleteMany({ where: { userId: { in: users } } });
      await tx.users.deleteMany({ where: { id: { in: users } } });
    },
    { timeout: 20000 },
  );
  await db.$disconnect();
});

describe('requirement resources, real HTTP/MySQL; storage boundary replaced', () => {
  it('rechecks access after cloud I/O when initial resource and attachment reads share a transaction', async () => {
    const rid = await req(),
      created = await file(rid);
    const originalRead = cloud.read.bind(cloud);
    const read = vi.spyOn(cloud, 'read').mockImplementationOnce(async (...args) => {
      const stream = await originalRead(...args);
      await db.projectMembers.update({
        where: { projectId_userId: { projectId, userId: member } },
        data: { status: 'removed' },
      });
      return stream;
    });
    try {
      const response = await app.inject({
        method: 'GET',
        url: `${prefix}/requirements/${rid}/resources/${created.node.id}/markdown`,
        headers: headers(member),
      });
      expect(response.statusCode, response.body).toBe(404);
    } finally {
      read.mockRestore();
      await db.projectMembers.update({
        where: { projectId_userId: { projectId, userId: member } },
        data: { status: 'active' },
      });
    }
    const response = await app.inject({
      method: 'GET',
      url: `${prefix}/requirements/${rid}/resources/${created.node.id}/markdown`,
      headers: headers(member),
    });
    expect(response.statusCode, response.body).toBe(200);
  });
  it('uploads and reads PRD; rejects same-name concurrent writes and cross-demand mounting', async () => {
    const rid = await req(),
      created = await file(rid);
    const response = await app.inject({
      method: 'GET',
      url: `${prefix}/requirements/${rid}/resources/${created.node.id}/markdown`,
      headers: headers(),
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(resourceMarkdown.parse(response.json<unknown>()).headings[0]?.id).toBe('line-1');
    const current = await tree(rid);
    const payload = {
      category: 'prd',
      nodeType: 'folder',
      name: 'folder',
      treeVersion: current.treeVersion,
    };
    const results = await Promise.all(
      [1, 2].map(() =>
        app.inject({
          method: 'POST',
          url: `${prefix}/requirements/${rid}/resources`,
          headers: headers(),
          payload,
        }),
      ),
    );
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const other = await req();
    const temp = await upload(rid, 'prd');
    const wrong = await app.inject({
      method: 'POST',
      url: `${prefix}/requirements/${other}/resources`,
      headers: headers(),
      payload: {
        category: 'prd',
        nodeType: 'file',
        name: 'wrong',
        attachmentId: temp.id,
        treeVersion: 0,
      },
    });
    expect(wrong.statusCode).toBe(409);
    const ordinary = await app.inject({
      method: 'PATCH',
      url: `${prefix}/requirements/${rid}`,
      headers: headers(),
      payload: { version: 0, attachments: { mountIds: [created.node.attachmentId] } },
    });
    expect(ordinary.statusCode).toBe(400);
  });
  it('keeps idempotent creates and disallows non-uploader replacement and non-member reads', async () => {
    const rid = await req(),
      temp = await upload(rid, 'prd'),
      key = newId(),
      payload = {
        category: 'prd',
        nodeType: 'file',
        name: 'same',
        attachmentId: temp.id,
        treeVersion: 0,
      };
    const send = () =>
      app.inject({
        method: 'POST',
        url: `${prefix}/requirements/${rid}/resources`,
        headers: { ...headers(), 'idempotency-key': key },
        payload,
      });
    const first = resourceMutation.parse((await send()).json<unknown>());
    const replay = await send();
    expect(replay.statusCode, replay.body).toBe(200);
    expect(resourceMutation.parse(replay.json<unknown>()).node.id).toBe(first.node.id);
    const replacement = await upload(rid, 'prd', '# New', member);
    const denied = await app.inject({
      method: 'POST',
      url: `${prefix}/requirements/${rid}/resources/${first.node.id}/replace`,
      headers: headers(member),
      payload: { version: 1, treeVersion: 1, attachmentId: replacement.id },
    });
    expect(denied.statusCode).toBe(403);
    const hidden = await app.inject({
      method: 'GET',
      url: `${prefix}/requirements/${rid}/resources?category=prd`,
      headers: headers(outsider),
    });
    expect([403, 404]).toContain(hidden.statusCode);
  });
  it('runs HTML only through isolated host, consumes ticket once, and rechecks source and session', async () => {
    const rid = await req(),
      created = await file(
        rid,
        'prototype',
        '<!doctype html><html><button onclick="this.textContent=\'ok\'">click</button></html>',
      );
    const ticketResponse = await app.inject({
      method: 'POST',
      url: `${prefix}/requirements/${rid}/resources/${created.node.id}/preview-tickets`,
      headers: headers(),
      payload: { contentRevision: 1 },
    });
    expect(ticketResponse.statusCode, ticketResponse.body).toBe(200);
    const ticket = previewTicket.parse(ticketResponse.json<unknown>());
    const render = () =>
      app.inject({
        method: 'POST',
        url: '/api/requirement-preview/render',
        headers: {
          host: '127.0.0.1:5174',
          origin: 'http://127.0.0.1:5173',
          'content-type': 'application/x-www-form-urlencoded',
        },
        payload: new URLSearchParams({ ticket: ticket.ticket }).toString(),
      });
    const first = await render();
    expect(first.statusCode, first.body).toBe(200);
    expect(first.headers['content-security-policy']).toContain('sandbox allow-scripts');
    expect(first.headers['x-frame-options']).toBeUndefined();
    expect((await render()).statusCode).toBe(403);
    const raw = await app.inject({
      method: 'GET',
      url: `${prefix}/requirements/${rid}/resources/${created.node.id}/download`,
      headers: headers(),
    });
    expect(raw.headers['content-disposition']).toContain('attachment;');
    const invalidHost = await app.inject({
      method: 'POST',
      url: '/api/requirement-preview/render',
      headers: {
        host: '127.0.0.1:5173',
        origin: 'http://127.0.0.1:5173',
        'content-type': 'application/x-www-form-urlencoded',
      },
      payload: 'ticket=' + ticket.ticket,
    });
    expect(invalidHost.statusCode).toBe(403);
  });
  it('deletes demand resources, references, and tickets atomically', async () => {
    const rid = await req();
    await file(rid);
    const orphan = await upload(rid, 'prd', '# Unmounted');
    const prototype = await file(rid, 'prototype', '<!doctype html><html>Prototype</html>');
    const ticket = await app.inject({
      method: 'POST',
      url: `${prefix}/requirements/${rid}/resources/${prototype.node.id}/preview-tickets`,
      headers: headers(),
      payload: { contentRevision: 1 },
    });
    expect(ticket.statusCode, ticket.body).toBe(200);
    const response = await app.inject({
      method: 'DELETE',
      url: `${prefix}/requirements/${rid}?version=0`,
      headers: headers(),
    });
    expect(response.statusCode, response.body).toBe(204);
    expect((await db.attachments.findUniqueOrThrow({ where: { id: orphan.id } })).status).toBe(
      'deleted',
    );
    const read = await app.inject({
      method: 'GET',
      url: `${prefix}/attachments/${orphan.id}/content`,
      headers: headers(),
    });
    expect(read.statusCode).toBe(404);
    expect(await db.requirementResources.count({ where: { requirementId: rid } })).toBe(0);
    expect(await db.requirementPreviewTickets.count({ where: { requirementId: rid } })).toBe(0);
    expect(
      await db.attachmentReferences.count({
        where: {
          tenantId,
          documentType: 'requirement_resource',
          attachmentId: {
            in: (
              await db.attachments.findMany({
                where: { tenantId, intendedRequirementId: rid },
                select: { id: true },
              })
            ).map((f) => f.id),
          },
        },
      }),
    ).toBe(0);
  });
  it('expires preview credentials and permits archived reading without writes', async () => {
    const rid = await req(),
      prd = await file(rid),
      prototype = await file(rid, 'prototype', '<!doctype html><html>Archived</html>');
    const ticket = previewTicket.parse(
      (
        await app.inject({
          method: 'POST',
          url: `${prefix}/requirements/${rid}/resources/${prototype.node.id}/preview-tickets`,
          headers: headers(),
          payload: { contentRevision: 1 },
        })
      ).json<unknown>(),
    );
    await db.requirementPreviewTickets.updateMany({
      where: { requirementId: rid },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await app.inject({
      method: 'POST',
      url: '/api/requirement-preview/render',
      headers: {
        host: '127.0.0.1:5174',
        origin: 'http://127.0.0.1:5173',
        'content-type': 'application/x-www-form-urlencoded',
      },
      payload: new URLSearchParams({ ticket: ticket.ticket }).toString(),
    });
    expect(expired.statusCode).toBe(403);
    const actor = await app.get(AuthService).authenticate(tokens.get(owner) ?? '');
    const project = await db.projects.findUniqueOrThrow({ where: { id: projectId } });
    await app
      .get(ProjectsService)
      .lifecycle(actor, tenantId, projectId, project.version, 'archive', newId());
    try {
      expect(
        (
          await app.inject({
            method: 'GET',
            url: `${prefix}/requirements/${rid}/resources/${prd.node.id}/markdown`,
            headers: headers(),
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `${prefix}/requirements/${rid}/resources/${prototype.node.id}/preview-tickets`,
            headers: headers(),
            payload: { contentRevision: 1 },
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `${prefix}/requirements/${rid}/resources`,
            headers: headers(),
            payload: { category: 'prd', nodeType: 'folder', name: 'blocked', treeVersion: 2 },
          })
        ).statusCode,
      ).toBe(409);
    } finally {
      const current = await db.projects.findUniqueOrThrow({ where: { id: projectId } });
      await app
        .get(ProjectsService)
        .lifecycle(actor, tenantId, projectId, current.version, 'restore', newId());
    }
  });
});
