import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AccessService } from '../src/modules/access/access.service.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { RequirementResourcesService } from '../src/modules/requirements/requirement-resources.service.js';
import { RequirementsService } from '../src/modules/requirements/requirements.service.js';
import { resourceCreate } from '../src/modules/requirements/dto/requirement-resources.dto.js';
import { newId } from '../src/common/utils/id.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { RequirementChangesService } from '../src/modules/requirements/requirement-changes.service.js';
import { attachmentSchema } from '../src/modules/attachments/dto/attachments.dto.js';
import { requirementResponse } from '../src/modules/requirements/dto/requirements.dto.js';
import { resourceTree } from '../src/modules/requirements/dto/requirement-resources.dto.js';
import { FakeStorage } from './support/fake-storage.js';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';

const storage = new FakeStorage();
let f: ScopedFixture;

beforeAll(async () => {
  f = await scopedFixture(storage);
});
afterAll(async () => {
  if (f) await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
  await f?.cleanup();
});
afterEach(() => vi.restoreAllMocks());

function scope(requirementId: string) {
  return { tenantId: f.tenantId, projectId: f.projectId, requirementId };
}

async function auth() {
  return f.app.get(AuthService).issueAccess(f.member, f.tenantId);
}

async function createRequirement() {
  const response = await f.request(f.member, 'POST', '/requirements', {
    title: '资料快照需求',
    descriptionMd: '初始需求正文',
  });
  expect(response.statusCode, response.body).toBe(200);
  return requirementResponse.parse(response.json<unknown>());
}

async function upload(requirementId: string, content: string) {
  const token = await auth();
  const boundary = `changes-${requirementId}`;
  const response = await f.app.inject({
    method: 'POST',
    url: `/api/tenants/${f.tenantId}/projects/${f.projectId}/requirements/${requirementId}/resource-uploads?category=prd`,
    headers: {
      authorization: `Bearer ${token.accessToken}`,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="source.md"\r\nContent-Type: text/markdown\r\n\r\n${content}\r\n--${boundary}--\r\n`,
    ),
  });
  expect(response.statusCode, response.body).toBe(200);
  return attachmentSchema.parse(response.json<unknown>());
}

async function currentTree(requirementId: string) {
  const response = await f.request(
    f.member,
    'GET',
    `/requirements/${requirementId}/resources?category=prd`,
  );
  expect(response.statusCode, response.body).toBe(200);
  return resourceTree.parse(response.json<unknown>());
}

async function addPrd(requirementId: string, content: string) {
  const attachment = await upload(requirementId, content);
  const tree = await currentTree(requirementId);
  const response = await f.request(f.member, 'POST', `/requirements/${requirementId}/resources`, {
    category: 'prd',
    nodeType: 'file',
    name: '需求资料',
    attachmentId: attachment.id,
    treeVersion: tree.treeVersion,
  });
  expect(response.statusCode, response.body).toBe(200);
  return f.db.requirementResources.findFirstOrThrow({
    where: { ...scope(requirementId), nodeType: 'file', category: 'prd' },
  });
}

describe('requirement content snapshots', () => {
  it.each(['web', 'pat'] as const)(
    'keeps both changes when %s resource creation waits behind a content update',
    async (kind) => {
      const r = await createRequirement();
      const attachment = await upload(r.id, '# concurrent PRD');
      await f.db.tenantSettings.update({
        where: { tenantId: f.tenantId },
        data: { developerAccessEnabled: true },
      });
      const token =
        kind === 'pat'
          ? await f.app
              .get(DeveloperTokensService)
              .create(f.member, f.tenantId, { name: 'Source race' })
          : null;
      const actor = token ? { ...f.member, personalTokenId: token.item.id } : f.member;
      const access = f.app.get(AccessService);
      const original = access.project.bind(access);
      let ready = () => {},
        resume = () => {},
        paused = false;
      const entered = new Promise<void>((resolve) => {
        ready = resolve;
      });
      const released = new Promise<void>((resolve) => {
        resume = resolve;
      });
      vi.spyOn(access, 'project').mockImplementation(async (...args) => {
        const result = await original(...args);
        if (!paused && args[3]?.write) {
          paused = true;
          ready();
          await released;
        }
        return result;
      });
      const save = f.app.get(RequirementResourcesService).create(
        actor,
        scope(r.id),
        resourceCreate.parse({
          category: 'prd',
          nodeType: 'file',
          name: 'Concurrent PRD',
          attachmentId: attachment.id,
          treeVersion: 0,
        }),
        newId(),
      );
      const outcome = save.then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
      await entered;
      try {
        const updated = await f.app
          .get(RequirementsService)
          .patch(f.member, f.tenantId, f.projectId, r.id, {
            version: r.version,
            title: 'Concurrent updated title',
          });
        expect(updated.title).toBe('Concurrent updated title');
      } finally {
        resume();
      }
      const result = await outcome;
      expect(result).not.toHaveProperty('error');
      const current = await f.db.requirements.findUniqueOrThrow({ where: { id: r.id } });
      expect(current.contentChangeRevision).toBe(2);
      const snapshots = await f.db.requirementSourceSnapshots.findMany({
        where: { requirementId: r.id },
        orderBy: { seq: 'asc' },
      });
      expect(snapshots.map((row) => row.seq)).toEqual([0, 1, 2]);
      expect(snapshots[2]?.parentSourceSnapshotId).toBe(snapshots[1]?.id);
      expect(JSON.stringify(snapshots[2]?.snapshotJson)).toContain('Concurrent updated title');
      expect(JSON.stringify(snapshots[2]?.snapshotJson)).toContain('Concurrent PRD');
    },
  );
  it('keeps replaced and deleted source files readable from their immutable snapshots', async () => {
    const requirement = await createRequirement();
    const initial = await f.db.requirements.findUniqueOrThrow({
      where: { id: requirement.id },
      select: { contentChangeRevision: true, currentSourceSnapshotId: true },
    });
    expect(initial.contentChangeRevision).toBe(0);
    expect(initial.currentSourceSnapshotId).not.toBeNull();

    const resource = await addPrd(requirement.id, '# 第一版\n旧资料正文');
    const firstChange = await f.db.requirementContentChanges.findUniqueOrThrow({
      where: { requirementId_revision: { requirementId: requirement.id, revision: 1 } },
      select: { afterSnapshotId: true },
    });
    const replacement = await upload(requirement.id, '# 第二版\n新资料正文');
    const replaceTree = await currentTree(requirement.id);
    const replaced = await f.request(
      f.member,
      'POST',
      `/requirements/${requirement.id}/resources/${resource.id}/replace`,
      {
        attachmentId: replacement.id,
        treeVersion: replaceTree.treeVersion,
        version: resource.version,
      },
    );
    expect(replaced.statusCode, replaced.body).toBe(200);
    const detail = await f.request(f.member, 'GET', `/requirements/${requirement.id}`);
    expect(detail.statusCode, detail.body).toBe(200);
    expect(requirementResponse.parse(detail.json<unknown>()).recentChanges).toMatchObject([
      { revision: 2, action: 'replace', sourceName: resource.name },
      { revision: 1, action: 'add', sourceName: resource.name },
    ]);
    const secondChange = await f.db.requirementContentChanges.findUniqueOrThrow({
      where: { requirementId_revision: { requirementId: requirement.id, revision: 2 } },
      select: { afterSnapshotId: true },
    });

    const changes = f.app.get(RequirementChangesService);
    await expect(
      changes.resolveSnapshotSources(
        f.member,
        scope(requirement.id),
        AbortSignal.timeout(10000),
        firstChange.afterSnapshotId,
      ),
    ).resolves.toMatchObject({
      documents: [{ id: resource.id, kind: 'prd', text: '# 第一版\n旧资料正文' }],
      missing: [],
    });

    const live = await f.db.requirementResources.findUniqueOrThrow({ where: { id: resource.id } });
    const deleteTree = await currentTree(requirement.id);
    const token = await auth();
    const deleted = await f.app.inject({
      method: 'DELETE',
      url: `/api/tenants/${f.tenantId}/projects/${f.projectId}/requirements/${requirement.id}/resources/${resource.id}?treeVersion=${deleteTree.treeVersion}&version=${live.version}`,
      headers: { authorization: `Bearer ${token.accessToken}` },
    });
    expect(deleted.statusCode, deleted.body).toBe(204);

    await expect(
      changes.resolveSnapshotSources(
        f.member,
        scope(requirement.id),
        AbortSignal.timeout(10000),
        secondChange.afterSnapshotId,
      ),
    ).resolves.toMatchObject({
      documents: [{ id: resource.id, kind: 'prd', text: '# 第二版\n新资料正文' }],
      missing: [],
    });
    const current = await f.db.requirements.findUniqueOrThrow({
      where: { id: requirement.id },
      select: { contentChangeRevision: true },
    });
    expect(current.contentChangeRevision).toBe(3);
  });

  it('does not create a content revision for resource metadata or business-module changes', async () => {
    const requirement = await createRequirement();
    const resource = await addPrd(requirement.id, '# 正文\n保持不变');
    const before = await f.db.requirements.findUniqueOrThrow({
      where: { id: requirement.id },
      select: { contentChangeRevision: true },
    });
    expect(before.contentChangeRevision).toBe(1);

    const tree = await currentTree(requirement.id);
    const renamed = await f.request(
      f.member,
      'PATCH',
      `/requirements/${requirement.id}/resources/${resource.id}`,
      {
        version: resource.version,
        treeVersion: tree.treeVersion,
        name: '只改资料名称',
      },
    );
    expect(renamed.statusCode, renamed.body).toBe(200);
    await f.db.requirementBusinessModules.create({
      data: {
        id: crypto.randomUUID(),
        ...scope(requirement.id),
        name: '仅业务模块元数据',
      },
    });
    const after = await f.db.requirements.findUniqueOrThrow({
      where: { id: requirement.id },
      select: { contentChangeRevision: true },
    });
    expect(after.contentChangeRevision).toBe(before.contentChangeRevision);
    expect(
      await f.db.requirementContentChanges.count({ where: { ...scope(requirement.id) } }),
    ).toBe(1);
  });

  it('continues only for a confirmed missing source object and surfaces storage failures', async () => {
    const missingRequirement = await createRequirement();
    const missingResource = await addPrd(missingRequirement.id, '# 可缺失\n其余资料仍可继续');
    const missingSnapshot = await f.db.requirements.findUniqueOrThrow({
      where: { id: missingRequirement.id },
      select: { currentSourceSnapshotId: true },
    });
    const attachment = await f.db.attachments.findUniqueOrThrow({
      where: { id: missingResource.attachmentId ?? '' },
      select: { storageKey: true },
    });
    storage.objects.delete(attachment.storageKey);
    const changes = f.app.get(RequirementChangesService);
    await expect(
      changes.resolveSnapshotSources(
        f.member,
        scope(missingRequirement.id),
        AbortSignal.timeout(10000),
        missingSnapshot.currentSourceSnapshotId,
      ),
    ).resolves.toMatchObject({
      documents: [],
      missing: [
        { resourceId: missingResource.id, name: '需求资料', reason: 'ATTACHMENT_UNAVAILABLE' },
      ],
    });

    const unavailableRequirement = await createRequirement();
    await addPrd(unavailableRequirement.id, '# 存储故障\n必须停止');
    const unavailableSnapshot = await f.db.requirements.findUniqueOrThrow({
      where: { id: unavailableRequirement.id },
      select: { currentSourceSnapshotId: true },
    });
    storage.failRead = true;
    try {
      await expect(
        changes.resolveSnapshotSources(
          f.member,
          scope(unavailableRequirement.id),
          AbortSignal.timeout(10000),
          unavailableSnapshot.currentSourceSnapshotId,
        ),
      ).rejects.toThrow();
    } finally {
      storage.failRead = false;
    }
  });
});
