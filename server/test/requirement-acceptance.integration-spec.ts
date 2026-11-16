import { requirementUpdateResult } from '../src/modules/requirements/dto/requirements.dto.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { FakeStorage } from './support/fake-storage.js';
import { newId } from '../src/common/utils/id.js';
import {
  requirementResponse,
  requirementList,
} from '../src/modules/requirements/dto/requirements.dto.js';

let f: ScopedFixture, other: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture(new FakeStorage());
  other = await scopedFixture(undefined);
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
    expect(patched.json<unknown>()).not.toHaveProperty('acceptanceCriteriaMd');
    expect(
      (await f.db.requirements.findUniqueOrThrow({ where: { id: row.id } })).acceptanceCriteriaMd,
    ).toBe(row.acceptanceCriteriaMd);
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
    expect(requirementUpdateResult.parse(cleared.json<unknown>()).acceptanceCriteriaMd).toBeNull();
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
});
