import { afterAll, beforeAll, expect, it } from 'vitest';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import { newId } from '../src/common/utils/id.js';
import { RequirementsService } from '../src/modules/requirements/requirements.service.js';
import {
  requirementResponse,
  requirementUpdateResult,
} from '../src/modules/requirements/dto/requirements.dto.js';
import {
  resourceMutation,
  resourceTree,
} from '../src/modules/requirements/dto/requirement-resources.dto.js';

let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  await f?.cleanup();
});
async function create() {
  const response = await f.request(f.member, 'POST', '/requirements', {
    title: 'Sparse writes',
    acceptanceCriteriaMd: 'Keep acceptance',
  });
  expect(response.statusCode, response.body).toBe(200);
  return requirementResponse.parse(response.json<unknown>());
}
it('projects legacy full-detail idempotency results onto the exact fields of the original PATCH', async () => {
  const row = await create(),
    key = newId();
  const service = f.app.get(RequirementsService);
  const body = { version: row.version, priority: 'P0' as const };
  const result = await service.patch(f.member, f.tenantId, f.projectId, row.id, body, key);
  await f.db.idempotencyKeys.updateMany({
    where: { tenantId: f.tenantId, key },
    data: { responseJson: { ...row, ...result } },
  });
  const replay = await service.patch(f.member, f.tenantId, f.projectId, row.id, body, key);
  expect(replay).toEqual(result);
  expect(Object.keys(replay).sort()).toEqual(['id', 'priority', 'updatedAt', 'version']);
});

it('returns only patched fields and preserves canonical content and the committed timestamp', async () => {
  const row = await create();
  const acceptanceDocument = {
    version: 1,
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Keep acceptance' }] }],
    },
  };
  await f.db.requirements.updateMany({
    where: { id: row.id },
    data: { documents: { ...row.documents, acceptanceCriteriaMd: acceptanceDocument } },
  });
  const priority = await f.request(f.member, 'PATCH', `/requirements/${row.id}`, {
    version: row.version,
    priority: 'P1',
  });
  expect(priority.statusCode, priority.body).toBe(200);
  expect(Object.keys(priority.json<object>()).sort()).toEqual([
    'id',
    'priority',
    'updatedAt',
    'version',
  ]);
  const document = {
    version: 1,
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Canonical text' }] }],
    },
  };
  const content = await f.request(f.member, 'PATCH', `/requirements/${row.id}`, {
    version: 1,
    documents: { descriptionMd: document },
  });
  expect(content.statusCode, content.body).toBe(200);
  const result = requirementUpdateResult.parse(content.json<unknown>());
  expect(Object.keys(result).sort()).toEqual([
    'descriptionMd',
    'documents',
    'id',
    'updatedAt',
    'version',
  ]);
  expect(result.descriptionMd).toBe('Canonical text');
  expect(result.documents).toEqual({ descriptionMd: document });
  const saved = await f.db.requirements.findUniqueOrThrow({ where: { id: row.id } });
  expect(saved.updatedAt.toISOString()).toBe(result.updatedAt);
  expect(saved.acceptanceCriteriaMd).toBe('Keep acceptance');
  expect(saved.documents).toMatchObject({ acceptanceCriteriaMd: acceptanceDocument });
  const clear = await f.request(f.member, 'PATCH', `/requirements/${row.id}`, {
    version: 2,
    descriptionMd: null,
  });
  expect(clear.statusCode, clear.body).toBe(200);
  expect(requirementUpdateResult.parse(clear.json<unknown>()).documents).toEqual({
    descriptionMd: null,
  });
  expect(
    (await f.request(f.member, 'PATCH', `/requirements/${row.id}`, { version: 2, title: 'Stale' }))
      .statusCode,
  ).toBe(409);
  const assignment = await f.request(f.member, 'PATCH', `/requirements/${row.id}`, {
    version: 3,
    assigneeId: f.member.userId,
  });
  expect(assignment.statusCode, assignment.body).toBe(200);
  expect(assignment.json<unknown>()).toMatchObject({
    assignee: { id: f.member.userId, displayName: 'member' },
  });
  const attachment = await f.request(f.member, 'PATCH', `/requirements/${row.id}`, {
    version: 4,
    attachments: { mountIds: [] },
  });
  expect(attachment.statusCode, attachment.body).toBe(200);
  expect(Object.keys(attachment.json<object>()).sort()).toEqual(['id', 'updatedAt', 'version']);

  const sameMarkdown = await f.request(f.member, 'PATCH', `/requirements/${row.id}`, {
    version: 5,
    acceptanceCriteriaMd: 'Keep acceptance',
  });
  expect(sameMarkdown.statusCode, sameMarkdown.body).toBe(200);
  expect(requirementUpdateResult.parse(sameMarkdown.json<unknown>()).documents).toEqual({
    acceptanceCriteriaMd: null,
  });
  const detail = await f.request(f.member, 'GET', `/requirements/${row.id}`);
  expect(detail.statusCode, detail.body).toBe(200);
  const history = requirementResponse.parse(detail.json<unknown>()).recentChanges;
  expect(history?.[0]).toMatchObject({ revision: 5, fields: ['acceptanceCriteriaMd'] });
});

it('returns resource identifiers and versions while reordering all affected siblings atomically', async () => {
  const row = await create();
  const path = `/requirements/${row.id}/resources`;
  const nodes = [];
  for (let index = 0; index < 4; index++) {
    const response = await f.request(f.member, 'POST', path, {
      category: 'prd',
      nodeType: 'folder',
      parentId: null,
      name: `Folder ${index}`,
      treeVersion: index,
    });
    expect(response.statusCode, response.body).toBe(200);
    const result = resourceMutation.parse(response.json<unknown>());
    expect(Object.keys(result.node).sort()).toEqual(['contentRevision', 'id', 'version']);
    nodes.push(result.node);
  }
  const first = nodes[0];
  if (!first) throw new Error('Missing first node');
  const moved = await f.request(f.member, 'PATCH', `${path}/${first.id}`, {
    treeVersion: 4,
    version: first.version,
    sortOrder: 3,
  });
  expect(moved.statusCode, moved.body).toBe(200);
  const tree = resourceTree.parse(
    (await f.request(f.member, 'GET', `${path}?category=prd`)).json<unknown>(),
  );
  expect(tree.items.map((item) => item.id)).toEqual([
    ...nodes.slice(1).map((item) => item.id),
    first.id,
  ]);
  expect(tree.items.map((item) => item.sortOrder)).toEqual([0, 1, 2, 3]);
  expect(tree.items.every((item) => item.version === 2)).toBe(true);
  expect(tree.treeVersion).toBe(5);
});
