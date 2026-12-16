import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { FakeStorage } from './support/fake-storage.js';
import { newId } from '../src/common/utils/id.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { sessionResponse } from '../src/modules/developer-access/developer-rest.dto.js';
import {
  createRequirementResponse,
  updateRequirementResponse,
  createResourceResponse,
} from '../src/modules/developer-access/developer-authoring.dto.js';
import { attachmentSchema } from '../src/modules/attachments/dto/attachments.dto.js';
import { requirementContextResponse } from '../src/modules/developer-access/developer-rest.dto.js';
import { requirementSyncResponse } from '../src/modules/developer-access/developer-requirement-sync.service.js';

let f: ScopedFixture, storage: FakeStorage, member: string, outsider: string;
const sessionEnvelope = sessionResponse;
const requirementEnvelope = createRequirementResponse;
const resourceEnvelope = createResourceResponse;
const uploadEnvelope = attachmentSchema;
const contextEnvelope = requirementContextResponse;

async function post(path: string, payload: object, bearer = member) {
  return f.app.inject({
    method: 'POST',
    url: '/api/developer/' + path,
    headers: { authorization: 'Bearer ' + bearer },
    payload,
  });
}
async function exchange(pat: string) {
  const response = await post('token', {}, pat);
  expect(response.statusCode, response.body).toBe(200);
  return sessionEnvelope.parse(response.json<unknown>()).accessToken;
}
async function upload(
  requirementId: string,
  category: 'prd' | 'prototype',
  name: string,
  content: string,
  bearer = member,
) {
  const boundary = 'boundary' + newId();
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${
        category === 'prd' ? 'text/markdown' : 'text/html'
      }\r\n\r\n`,
    ),
    Buffer.from(content),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const query = new URLSearchParams({
    projectId: f.projectId,
    requirementId,
    category,
  });
  return f.app.inject({
    method: 'POST',
    url: '/api/developer/requirements/resource-uploads?' + query.toString(),
    headers: {
      authorization: 'Bearer ' + bearer,
      'content-type': 'multipart/form-data; boundary=' + boundary,
    },
    payload,
  });
}
async function context(requirementId: string) {
  const response = await post('requirements/context', {
    projectId: f.projectId,
    requirementId,
    includeRelatedTasks: false,
  });
  expect(response.statusCode, response.body).toBe(200);
  return contextEnvelope.parse(response.json<unknown>());
}
async function createRequirement(extra: object = {}, bearer = member) {
  return post(
    'requirements',
    {
      projectId: f.projectId,
      title: '对话生成的需求',
      descriptionMd: '成员可以创建需求并上传资料。',
      acceptanceCriteriaMd: '创建后重新读取可见，资料树包含 PRD 与交互稿。',
      priority: 'P1',
      idempotencyKey: newId(),
      ...extra,
    },
    bearer,
  );
}
beforeAll(async () => {
  storage = new FakeStorage();
  f = await scopedFixture(storage);
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  const tokens = f.app.get(DeveloperTokensService);
  member = await exchange((await tokens.create(f.member, f.tenantId, { name: 'author' })).token);
  outsider = await exchange(
    (await tokens.create(f.outsider, f.tenantId, { name: 'outsider' })).token,
  );
});
afterAll(async () => {
  if (f) {
    await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
    await f.db.requirementResources.deleteMany({ where: { tenantId: f.tenantId } });
    await f.cleanup();
  }
});

describe('developer requirement authoring', () => {
  it('creates a draft requirement, replays the same key and reads it back', async () => {
    const key = newId();
    const first = await createRequirement({ idempotencyKey: key });
    expect(first.statusCode, first.body).toBe(200);
    const created = requirementEnvelope.parse(first.json<unknown>());
    expect(created.status).toBe('draft');
    expect(created.title).toBe('对话生成的需求');
    expect(created.assignee?.id).toBe(f.member.userId);
    expect(
      (await f.db.requirements.findUniqueOrThrow({ where: { id: created.id } })).assigneeId,
    ).toBe(f.member.userId);
    expect(created.acceptanceCriteriaMd).toBe('创建后重新读取可见，资料树包含 PRD 与交互稿。');

    const replay = await createRequirement({ idempotencyKey: key });
    expect(replay.statusCode, replay.body).toBe(200);
    expect(requirementEnvelope.parse(replay.json<unknown>()).id).toBe(created.id);
    expect(
      await f.db.requirements.count({
        where: { tenantId: f.tenantId, projectId: f.projectId, title: '对话生成的需求' },
      }),
    ).toBe(1);

    const read = await context(created.id);
    expect(read.requirement.id).toBe(created.id);
    expect(read.requirement.descriptionMd).toContain('成员可以创建需求并上传资料。');
    expect(read.requirement.descriptionMd).toContain('变更内容说明');
    expect(read.requirement.descriptionMd).toContain('v1.0');
    expect(read.requirement.assignee?.id).toBe(f.member.userId);
    expect(read.prds.items).toEqual([]);
    expect(read.prototypes.items).toEqual([]);
  });

  it('rejects a tenant member who does not belong to the project', async () => {
    const response = await createRequirement({}, outsider);
    expect([403, 404]).toContain(response.statusCode);
  });

  it('rejects assignee override and archived writes while keeping the default local to developer creation', async () => {
    expect((await createRequirement({ assigneeId: f.leader.userId })).statusCode).toBe(400);
    const web = await f.request(f.member, 'POST', '/requirements', {
      title: 'Web creation keeps its existing assignment behavior',
      priority: 'P2',
    });
    expect(web.statusCode, web.body).toBe(200);
    expect(requirementEnvelope.parse(web.json<unknown>()).assignee).toBeNull();

    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    try {
      expect((await createRequirement()).statusCode).toBe(409);
    } finally {
      await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
    }
  });

  it('assigns the creator in an open iteration and rejects an iteration closed after selection', async () => {
    const iterationId = newId();
    await f.db.iterations.create({
      data: {
        id: iterationId,
        tenantId: f.tenantId,
        projectId: f.projectId,
        code: 'SCOPED-I-901',
        name: 'Selected iteration',
        createdBy: f.leader.userId,
        plannedStartDate: new Date('2026-11-01'),
        plannedEndDate: new Date('2026-11-30'),
      },
    });
    const response = await createRequirement({ iterationId });
    expect(response.statusCode, response.body).toBe(200);
    const created = requirementEnvelope.parse(response.json<unknown>());
    expect(created.assignee?.id).toBe(f.member.userId);
    expect(created.iterationId).toBe(iterationId);
    await f.db.iterations.update({ where: { id: iterationId }, data: { status: 'published' } });
    expect((await createRequirement({ iterationId })).statusCode).toBe(409);
    expect((await createRequirement({ iterationId: newId() })).statusCode).toBe(404);
  });

  it('uploads one PRD and one HTML prototype and mounts them under the requirement', async () => {
    const created = requirementEnvelope.parse((await createRequirement()).json<unknown>());
    const prd = uploadEnvelope.parse(
      (
        await upload(created.id, 'prd', '需求说明.md', '# 需求说明\n\n成员可以创建需求。\n')
      ).json<unknown>(),
    );
    const prototype = uploadEnvelope.parse(
      (
        await upload(
          created.id,
          'prototype',
          '交互稿.html',
          '<!doctype html><html><body><button>确认</button></body></html>',
        )
      ).json<unknown>(),
    );
    expect(prd.mimeType).toBe('text/markdown');
    expect(prototype.mimeType).toBe('text/html');

    let tree = await context(created.id);
    expect(tree.prds.treeVersion).toBe(0);
    const prdNode = resourceEnvelope.parse(
      (
        await post('requirements/resources', {
          projectId: f.projectId,
          requirementId: created.id,
          category: 'prd',
          name: '需求说明.md',
          attachmentId: prd.id,
          treeVersion: tree.prds.treeVersion,
          idempotencyKey: newId(),
        })
      ).json<unknown>(),
    );
    tree = await context(created.id);
    expect(tree.prds.treeVersion).toBe(1);
    const target = { projectId: f.projectId, requirementId: created.id };
    const initial = requirementSyncResponse.parse(
      (await post('requirements/sync', target)).json<unknown>(),
    );
    expect(initial.changes.resources).toMatchObject([
      { id: prdNode.node.id, contentRevision: prdNode.node.contentRevision, category: 'prd' },
    ]);
    const prototypeNode = resourceEnvelope.parse(
      (
        await post('requirements/resources', {
          projectId: f.projectId,
          requirementId: created.id,
          category: 'prototype',
          name: '交互稿.html',
          attachmentId: prototype.id,
          treeVersion: tree.prds.treeVersion,
          idempotencyKey: newId(),
        })
      ).json<unknown>(),
    );
    expect(
      (await f.db.requirementResources.findUniqueOrThrow({ where: { id: prdNode.node.id } })).name,
    ).toBe('需求说明.md');
    expect(
      (await f.db.requirementResources.findUniqueOrThrow({ where: { id: prototypeNode.node.id } }))
        .name,
    ).toBe('交互稿.html');

    const read = await post('requirements/context', {
      projectId: f.projectId,
      requirementId: created.id,
      resourceId: prdNode.node.id,
      contentRevision: prdNode.node.contentRevision,
    });
    expect(read.statusCode, read.body).toBe(200);
    const snapshot = contextEnvelope.parse(read.json<unknown>());
    const update = requirementSyncResponse.parse(
      (await post('requirements/sync', { ...target, known: initial.current })).json<unknown>(),
    );
    expect(Object.keys(update.changes)).toEqual(['resources']);
    expect(update.current.treeVersion).toBe(snapshot.prds.treeVersion);
    expect(update.changes.resources?.map((node) => node.id).sort()).toEqual(
      [prdNode.node.id, prototypeNode.node.id].sort(),
    );
    expect(snapshot.prds.document?.markdown).toContain('成员可以创建需求');
    expect(snapshot.prds.treeVersion).toBe(prototypeNode.treeVersion);
    expect(snapshot.prds.items).toMatchObject([{ id: prdNode.node.id, contentRead: true }]);
    expect(snapshot.prototypes.items).toMatchObject([
      { id: prototypeNode.node.id, contentRead: false },
    ]);
  });
  it('updates selected fields idempotently while preserving rich text and ownership', async () => {
    const created = requirementEnvelope.parse((await createRequirement()).json<unknown>());
    const rich = {
      version: 1,
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: '保留的正文' }] }],
      },
    };
    const edited = await f.request(f.member, 'PATCH', `/requirements/${created.id}`, {
      version: created.version,
      documents: { descriptionMd: rich },
    });
    expect(edited.statusCode, edited.body).toBe(200);
    const before = await context(created.id);
    const body = {
      projectId: f.projectId,
      requirementId: created.id,
      expectedVersion: before.requirement.version,
      title: '更新后的需求名称',
      idempotencyKey: newId(),
    };
    const result = await post('requirements/update', body);
    expect(result.statusCode, result.body).toBe(200);
    const updated = updateRequirementResponse.parse(result.json<unknown>());
    expect(Object.keys(updated).sort()).toEqual(['id', 'title', 'updatedAt', 'version']);
    const persisted = (await context(created.id)).requirement;
    expect(persisted).toMatchObject({
      id: created.id,
      title: body.title,
      version: before.requirement.version + 1,
      priority: 'P1',
      status: before.requirement.status,
      iterationId: before.requirement.iterationId,
      assignee: before.requirement.assignee,
    });
    expect(persisted.documents).toEqual(before.requirement.documents);
    const count = await f.db.requirementContentChanges.count({
      where: { requirementId: created.id },
    });
    const replay = await post('requirements/update', body);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json()).toEqual(result.json());
    expect(
      await f.db.requirementContentChanges.count({ where: { requirementId: created.id } }),
    ).toBe(count);
    expect((await post('requirements/update', { ...body, title: '同键不同内容' })).statusCode).toBe(
      409,
    );
    const cleared = await post('requirements/update', {
      projectId: f.projectId,
      requirementId: created.id,
      expectedVersion: updated.version,
      acceptanceCriteriaMd: null,
      idempotencyKey: newId(),
    });
    expect(cleared.statusCode, cleared.body).toBe(200);
    expect(
      updateRequirementResponse.parse(cleared.json<unknown>()).acceptanceCriteriaMd,
    ).toBeNull();
    expect((await context(created.id)).requirement.descriptionMd).toContain('保留的正文');
    const clearedRow = updateRequirementResponse.parse(cleared.json<unknown>());
    const description = before.requirement.descriptionMd + '\n\n补充后的范围';
    const contentUpdate = await post('requirements/update', {
      projectId: f.projectId,
      requirementId: created.id,
      expectedVersion: clearedRow.version,
      descriptionMd: description,
      priority: 'P0',
      idempotencyKey: newId(),
    });
    expect(contentUpdate.statusCode, contentUpdate.body).toBe(200);
    expect((await context(created.id)).requirement).toMatchObject({
      descriptionMd: description,
      priority: 'P0',
      title: body.title,
    });
  });

  it('rejects stale versions, empty updates, unauthorized fields and archived or out-of-scope updates', async () => {
    const created = requirementEnvelope.parse((await createRequirement()).json<unknown>());
    const body = {
      projectId: f.projectId,
      requirementId: created.id,
      expectedVersion: created.version,
      title: '合法更新',
      idempotencyKey: newId(),
    };
    const success = await post('requirements/update', body);
    expect(success.statusCode, success.body).toBe(200);
    expect(
      (await post('requirements/update', { ...body, idempotencyKey: newId(), title: '过期更新' }))
        .statusCode,
    ).toBe(409);
    const { title: omittedTitle, ...empty } = body;
    expect(omittedTitle).toBe('合法更新');
    expect((await post('requirements/update', empty)).statusCode).toBe(400);
    for (const extra of [
      { assigneeId: f.leader.userId },
      { iterationId: null },
      { status: 'done' },
      { priority: null },
    ])
      expect((await post('requirements/update', { ...body, ...extra })).statusCode).toBe(400);
    expect([403, 404]).toContain((await post('requirements/update', body, outsider)).statusCode);
    expect([403, 404]).toContain(
      (await post('requirements/update', { ...body, projectId: newId() })).statusCode,
    );
    expect(
      (
        await post('requirements/update', {
          ...body,
          requirementId: newId(),
          idempotencyKey: newId(),
        })
      ).statusCode,
    ).toBe(404);
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    try {
      expect((await post('requirements/update', body)).statusCode).toBe(409);
    } finally {
      await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
    }
    expect((await context(created.id)).requirement.title).toBe('合法更新');
  });

  it('allows only one competing update for the same expected requirement version', async () => {
    const created = requirementEnvelope.parse((await createRequirement()).json<unknown>());
    const responses = await Promise.all(
      ['first', 'second'].map((title) =>
        post('requirements/update', {
          projectId: f.projectId,
          requirementId: created.id,
          expectedVersion: created.version,
          title,
          idempotencyKey: newId(),
        }),
      ),
    );
    expect(responses.map((row) => row.statusCode).sort()).toEqual([200, 409]);
    expect((await context(created.id)).requirement.version).toBe(created.version + 1);
  });

  it.each(['prd', 'prototype'] as const)(
    'replaces the original %s node and safely replays the result',
    async (category) => {
      const created = requirementEnvelope.parse((await createRequirement()).json<unknown>());
      const initial = uploadEnvelope.parse(
        (
          await upload(
            created.id,
            category,
            category === 'prd' ? 'old.md' : 'old.html',
            category === 'prd' ? '# old' : '<!doctype html><html><body>old</body></html>',
          )
        ).json<unknown>(),
      );
      const mounted = await post('requirements/resources', {
        projectId: f.projectId,
        requirementId: created.id,
        category,
        name: 'Original node',
        attachmentId: initial.id,
        treeVersion: 0,
        idempotencyKey: newId(),
      });
      expect(mounted.statusCode, mounted.body).toBe(200);
      const old = resourceEnvelope.parse(mounted.json<unknown>());
      const replacement = uploadEnvelope.parse(
        (
          await upload(
            created.id,
            category,
            category === 'prd' ? 'new.md' : 'new.html',
            category === 'prd'
              ? '# updated PRD'
              : '<!doctype html><html><body>updated prototype</body></html>',
          )
        ).json<unknown>(),
      );
      const body = {
        projectId: f.projectId,
        requirementId: created.id,
        resourceId: old.node.id,
        expectedVersion: old.node.version,
        treeVersion: old.treeVersion,
        attachmentId: replacement.id,
        idempotencyKey: newId(),
      };
      const wrongPurpose = uploadEnvelope.parse(
        (
          await upload(
            created.id,
            category === 'prd' ? 'prototype' : 'prd',
            category === 'prd' ? 'wrong.html' : 'wrong.md',
            category === 'prd' ? '<!doctype html><html><body>wrong</body></html>' : '# wrong',
          )
        ).json<unknown>(),
      );
      expect(
        (
          await post('requirements/resources/replace', {
            ...body,
            attachmentId: wrongPurpose.id,
            idempotencyKey: newId(),
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (
          await post('requirements/resources/replace', {
            ...body,
            expectedVersion: old.node.version + 1,
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (
          await post('requirements/resources/replace', {
            ...body,
            treeVersion: old.treeVersion + 1,
          })
        ).statusCode,
      ).toBe(409);
      const result = await post('requirements/resources/replace', body);
      expect(result.statusCode, result.body).toBe(200);
      const updated = resourceEnvelope.parse(result.json<unknown>());
      const persistedNode = await f.db.requirementResources.findUniqueOrThrow({
        where: { id: updated.node.id },
      });
      expect(persistedNode).toMatchObject({
        id: old.node.id,
        name: 'Original node',
        category,
        parentId: null,
        attachmentId: replacement.id,
        version: old.node.version + 1,
        contentRevision: old.node.contentRevision + 1,
      });
      const replay = await post('requirements/resources/replace', body);
      expect(replay.statusCode, replay.body).toBe(200);
      expect(replay.json()).toEqual(result.json());
      const latest = await context(created.id);
      expect([...latest.prds.items, ...latest.prototypes.items]).toHaveLength(1);
      expect(
        await f.db.attachmentReferences.count({
          where: { attachmentId: initial.id, documentType: 'requirement_source_snapshot' },
        }),
      ).toBeGreaterThan(0);
      if (category === 'prd') {
        const read = await post('requirements/context', {
          projectId: f.projectId,
          requirementId: created.id,
          resourceId: old.node.id,
          contentRevision: updated.node.contentRevision,
          includeRelatedTasks: false,
        });
        expect(read.statusCode, read.body).toBe(200);
        expect(contextEnvelope.parse(read.json<unknown>()).prds.document?.markdown).toContain(
          'updated PRD',
        );
      }
    },
  );

  it('does not let an unrelated project member replace another uploader’s resource', async () => {
    const created = requirementEnvelope.parse((await createRequirement()).json<unknown>());
    const file = uploadEnvelope.parse(
      (await upload(created.id, 'prd', 'owner.md', '# owner')).json<unknown>(),
    );
    const mounted = await post('requirements/resources', {
      projectId: f.projectId,
      requirementId: created.id,
      category: 'prd',
      name: 'Owner PRD',
      attachmentId: file.id,
      treeVersion: 0,
      idempotencyKey: newId(),
    });
    expect(mounted.statusCode, mounted.body).toBe(200);
    const node = resourceEnvelope.parse(mounted.json<unknown>());
    const membershipId = newId();
    await f.db.projectMembers.create({
      data: {
        id: membershipId,
        tenantId: f.tenantId,
        projectId: f.projectId,
        userId: f.outsider.userId,
        role: 'member',
        joinedAt: new Date(),
      },
    });
    try {
      const otherFile = uploadEnvelope.parse(
        (await upload(created.id, 'prd', 'other.md', '# other', outsider)).json<unknown>(),
      );
      const result = await post(
        'requirements/resources/replace',
        {
          projectId: f.projectId,
          requirementId: created.id,
          resourceId: node.node.id,
          expectedVersion: node.node.version,
          treeVersion: node.treeVersion,
          attachmentId: otherFile.id,
          idempotencyKey: newId(),
        },
        outsider,
      );
      expect(result.statusCode, result.body).toBe(403);
      expect((await context(created.id)).prds.items[0]?.attachmentId).toBe(file.id);
    } finally {
      await f.db.projectMembers.delete({ where: { id: membershipId } });
    }
  });
});
