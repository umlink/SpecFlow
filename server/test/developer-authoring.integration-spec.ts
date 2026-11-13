import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { FakeStorage } from './support/fake-storage.js';
import { newId } from '../src/common/utils/id.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { sessionResponse } from '../src/modules/developer-access/developer-rest.dto.js';
import {
  createRequirementResponse,
  createResourceResponse,
} from '../src/modules/developer-access/developer-authoring.dto.js';
import { attachmentSchema } from '../src/modules/attachments/dto/attachments.dto.js';
import { requirementContextResponse } from '../src/modules/developer-access/developer-rest.dto.js';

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
    await f.db.iterations.update({ where: { id: iterationId }, data: { status: 'completed' } });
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
    expect(prdNode.node.name).toBe('需求说明.md');
    expect(prototypeNode.node.name).toBe('交互稿.html');

    const read = await post('requirements/context', {
      projectId: f.projectId,
      requirementId: created.id,
      resourceId: prdNode.node.id,
      contentRevision: prdNode.node.contentRevision,
    });
    expect(read.statusCode, read.body).toBe(200);
    expect(contextEnvelope.parse(read.json<unknown>()).prds.document?.markdown).toContain(
      '成员可以创建需求',
    );
  });
});
