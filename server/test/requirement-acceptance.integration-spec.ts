import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { FakeStorage } from './support/fake-storage.js';
import { newId } from '../src/common/utils/id.js';
import { fixtureCode } from './support/business-code.js';
import {
  requirementResponse,
  requirementList,
} from '../src/modules/requirements/dto/requirements.dto.js';
import { BreakdownContextService } from '../src/modules/ai/breakdown-context.service.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';

let f: ScopedFixture, other: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture(new FakeStorage(), { legacyMcp: true });
  other = await scopedFixture(undefined, { legacyMcp: true });
});
afterAll(async () => {
  if (f) {
    await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
    await f.cleanup();
  }
  if (other) await other.cleanup();
});
async function create(extra: object = {}, key = newId()) {
  const response = await f.request(
    f.member,
    'POST',
    '/requirements',
    { title: 'Acceptance fixture', ...extra },
    key,
  );
  expect(response.statusCode, response.body).toBe(200);
  return requirementResponse.parse(response.json<unknown>());
}
describe('requirement acceptance criteria', () => {
  it('persists independent criteria, preserves omitted values, clears null and omits long fields from lists', async () => {
    expect((await create()).acceptanceCriteriaMd).toBeNull();
    const row = await create({
      descriptionMd: 'Business description',
      acceptanceCriteriaMd: '- [ ] Login succeeds\n- [ ] Invalid login is rejected',
    });
    const patched = await f.request(f.member, 'PATCH', '/requirements/' + row.id, {
      version: 0,
      descriptionMd: 'Updated description',
    });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(requirementResponse.parse(patched.json<unknown>()).acceptanceCriteriaMd).toBe(
      row.acceptanceCriteriaMd,
    );
    const detail = await f.request(f.member, 'GET', '/requirements/' + row.id);
    expect(requirementResponse.parse(detail.json<unknown>()).descriptionMd).toBe(
      'Updated description',
    );
    const list = requirementList.parse(
      (await f.request(f.member, 'GET', '/requirements')).json<unknown>(),
    );
    expect(list.items.find((item) => item.id === row.id)).not.toHaveProperty(
      'acceptanceCriteriaMd',
    );
    const cleared = await f.request(f.member, 'PATCH', '/requirements/' + row.id, {
      version: 1,
      acceptanceCriteriaMd: null,
    });
    expect(cleared.statusCode, cleared.body).toBe(200);
    expect(requirementResponse.parse(cleared.json<unknown>()).acceptanceCriteriaMd).toBeNull();
  });
  it('enforces the UTF-8 budget without partial creation', async () => {
    const boundary = 'a'.repeat(100 * 1024);
    expect((await create({ acceptanceCriteriaMd: boundary })).acceptanceCriteriaMd).toHaveLength(
      boundary.length,
    );
    const before = await f.db.requirements.count({ where: { tenantId: f.tenantId } });
    expect(
      (
        await f.request(f.member, 'POST', '/requirements', {
          title: 'Too large',
          acceptanceCriteriaMd: '验'.repeat(34134),
        })
      ).statusCode,
    ).toBe(400);
    expect(await f.db.requirements.count({ where: { tenantId: f.tenantId } })).toBe(before);
  });
  it('protects criteria and description with the same version under concurrent edits', async () => {
    const row = await create({
      acceptanceCriteriaMd: 'Original criteria',
      descriptionMd: 'Original description',
    });
    const results = await Promise.all([
      f.request(f.member, 'PATCH', '/requirements/' + row.id, {
        version: 0,
        acceptanceCriteriaMd: 'New criteria',
      }),
      f.request(f.member, 'PATCH', '/requirements/' + row.id, {
        version: 0,
        descriptionMd: 'New description',
      }),
    ]);
    expect(results.map((result) => result.statusCode).sort()).toEqual([200, 409]);
    const current = await f.db.requirements.findUniqueOrThrow({ where: { id: row.id } });
    expect(current.version).toBe(1);
    expect(
      (current.acceptanceCriteriaMd === 'New criteria') !==
        (current.descriptionMd === 'New description'),
    ).toBe(true);
  });
  it('rejects outsiders, foreign objects and archived writes while preserving criteria', async () => {
    const row = await create({ acceptanceCriteriaMd: 'Protected criteria' });
    expect((await f.request(f.outsider, 'GET', '/requirements/' + row.id)).statusCode).toBe(404);
    expect(
      (
        await f.request(f.outsider, 'PATCH', '/requirements/' + row.id, {
          version: 0,
          acceptanceCriteriaMd: 'No',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await other.request(other.member, 'PATCH', '/requirements/' + row.id, {
          version: 0,
          acceptanceCriteriaMd: 'No',
        })
      ).statusCode,
    ).toBe(404);
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    try {
      expect(
        (
          await f.request(f.member, 'PATCH', '/requirements/' + row.id, {
            version: 0,
            acceptanceCriteriaMd: null,
          })
        ).statusCode,
      ).toBe(409);
      expect(
        requirementResponse.parse(
          (await f.request(f.member, 'GET', '/requirements/' + row.id)).json<unknown>(),
        ).acceptanceCriteriaMd,
      ).toBe('Protected criteria');
    } finally {
      await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
    }
  });
  it('replays legacy create results with no criteria field without changing the old request hash', async () => {
    const key = newId(),
      row = await create({}, key);
    const legacy = z.record(z.string(), z.json()).parse(row);
    delete legacy.acceptanceCriteriaMd;
    await f.db.idempotencyKeys.updateMany({
      where: { tenantId: f.tenantId, userId: f.member.userId, scope: 'requirement.create', key },
      data: { responseJson: legacy },
    });
    expect((await create({}, key)).acceptanceCriteriaMd).toBeNull();
    expect(await f.db.requirements.count({ where: { id: row.id } })).toBe(1);
  });
  it('keeps the independent Markdown reference union even with unclosed fences, then removes the last reference', async () => {
    const id = newId();
    await f.db.attachments.create({
      data: {
        id,
        tenantId: f.tenantId,
        projectId: f.projectId,
        uploaderId: f.member.userId,
        storageKey: 'fixture/' + id,
        originalName: 'criteria.png',
        mimeType: 'image/png',
        sizeBytes: 1,
        status: 'temp',
        expiresAt: new Date(Date.now() + 3600000),
        uploadCompletedAt: new Date(),
      },
    });
    const image = `![criteria](aiflow-attachment:${id})`;
    const row = await create({ descriptionMd: '```unclosed', acceptanceCriteriaMd: image });
    expect(
      await f.db.attachmentReferences.count({
        where: { documentId: row.id, attachmentId: id, referenceType: 'inline' },
      }),
    ).toBe(1);
    expect(
      (
        await f.request(f.member, 'PATCH', '/requirements/' + row.id, {
          version: 0,
          descriptionMd: image,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await f.request(f.member, 'PATCH', '/requirements/' + row.id, {
          version: 1,
          acceptanceCriteriaMd: null,
        })
      ).statusCode,
    ).toBe(200);
    expect((await f.db.attachments.findUniqueOrThrow({ where: { id } })).status).toBe('active');
    expect(
      (
        await f.request(f.member, 'PATCH', '/requirements/' + row.id, {
          version: 2,
          descriptionMd: null,
        })
      ).statusCode,
    ).toBe(200);
    expect(await f.db.attachmentReferences.count({ where: { attachmentId: id } })).toBe(0);
    expect((await f.db.attachments.findUniqueOrThrow({ where: { id } })).status).toBe('deleted');
  });
  it('rejects foreign inline references and rolls back the criteria and version together', async () => {
    const id = newId();
    await other.db.attachments.create({
      data: {
        id,
        tenantId: other.tenantId,
        projectId: other.projectId,
        uploaderId: other.member.userId,
        storageKey: 'fixture/' + id,
        originalName: 'foreign.png',
        mimeType: 'image/png',
        sizeBytes: 1,
        status: 'temp',
        expiresAt: new Date(Date.now() + 3600000),
        uploadCompletedAt: new Date(),
      },
    });
    const row = await create({ acceptanceCriteriaMd: 'Original' });
    expect(
      (
        await f.request(f.member, 'PATCH', '/requirements/' + row.id, {
          version: 0,
          acceptanceCriteriaMd: `![foreign](aiflow-attachment:${id})`,
        })
      ).statusCode,
    ).toBe(404);
    expect(await f.db.requirements.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      acceptanceCriteriaMd: 'Original',
      version: 0,
    });
  });
  it('includes sanitized criteria in AI input and invalidates an old breakdown snapshot after editing', async () => {
    const row = await create({
      acceptanceCriteriaMd:
        'AC_SENTINEL ![secret](https://secret.example.test/private.png) <script>evil()</script>',
    });
    const context = f.app.get(BreakdownContextService),
      scope = { tenantId: f.tenantId, projectId: f.projectId, requirementId: row.id };
    const built = await context.build(f.member, scope, 0, []);
    expect(built.variables.requirement).toContain('acceptanceCriteriaMd');
    expect(built.variables.requirement).toContain('AC_SENTINEL');
    expect(built.variables.requirement).not.toMatch(/secret\.example|<script>/);
    expect(
      (
        await f.request(f.member, 'PATCH', '/requirements/' + row.id, {
          version: 0,
          acceptanceCriteriaMd: 'Changed criteria',
        })
      ).statusCode,
    ).toBe(200);
    await expect(
      f.db.$transaction((tx) => context.validate(tx, f.member, scope, 0, built.snapshot)),
    ).rejects.toMatchObject({ status: 409 });
    expect((await context.build(f.member, scope, 1, [])).contextHash).not.toBe(built.contextHash);
  });
  it('returns criteria in MCP requirement/task context and rejects completion using the old requirement version', async () => {
    const row = await create({ acceptanceCriteriaMd: 'MCP_AC_SENTINEL' });
    const task = await f.db.tasks.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        projectId: f.projectId,
        code: fixtureCode('T'),
        requirementId: row.id,
        title: 'MCP task',
        priority: 'P2',
        assigneeId: f.member.userId,
        createdBy: f.member.userId,
      },
    });
    await f.db.tenantSettings.update({
      where: { tenantId: f.tenantId },
      data: { developerAccessEnabled: true },
    });
    const { token } = await f.app
      .get(DeveloperTokensService)
      .create(f.member, f.tenantId, { name: 'criteria fixture' });
    const call = (name: string, args: object) =>
      f.app.inject({
        method: 'POST',
        url: '/api/mcp',
        headers: {
          authorization: 'Bearer ' + token,
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2025-11-25',
        },
        payload: {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: { projectId: f.projectId, ...args } },
        },
      });
    for (const [name, args] of [
      ['get_requirement_context', { requirementId: row.id }],
      ['get_task_context', { taskId: task.id }],
    ] as const) {
      const result = await call(name, args);
      expect(result.body).toContain('MCP_AC_SENTINEL');
      expect(result.body).not.toContain('"isError":true');
    }
    await f.request(f.member, 'PATCH', '/requirements/' + row.id, {
      version: 0,
      acceptanceCriteriaMd: 'Revised criteria',
    });
    const rejected = await call('complete_my_task', {
      taskId: task.id,
      expectedVersion: 0,
      requirementVersion: 0,
      summary: 'Old basis',
      idempotencyKey: newId(),
    });
    expect(rejected.body).toContain('VERSION_CONFLICT');
    expect((await f.db.tasks.findUniqueOrThrow({ where: { id: task.id } })).status).toBe('todo');
  });
});
