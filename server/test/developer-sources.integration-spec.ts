import { AuthService } from '../src/modules/identity/auth.service.js';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import { FakeStorage } from './support/fake-storage.js';
import { newId } from '../src/common/utils/id.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import {
  createRequirementResponse,
  createResourceResponse,
  resourceUploadResponse,
} from '../src/modules/developer-access/developer-authoring.dto.js';
import {
  requirementContextResponse,
  sessionResponse,
} from '../src/modules/developer-access/developer-rest.dto.js';
import {
  sourceHistoryResponse,
  sourceSnapshotResponse,
} from '../src/modules/requirements/dto/requirement-changes.dto.js';
import { resourceTextResponse } from '../src/modules/developer-access/developer-sources.service.js';

let f: ScopedFixture, token: string, requirementId: string;
const original = Buffer.from(
  '\uFEFF<!doctype html><html><body><button>保存资料</button><script>secretCode()</script><!--' +
    'x'.repeat(1024 * 1024) +
    '--></body></html>',
);
let resource: z.infer<typeof createResourceResponse>;
let snapshot: z.infer<typeof sourceSnapshotResponse>;
async function post(path: string, payload: object) {
  return f.app.inject({
    method: 'POST',
    url: '/api/developer/requirements' + (path ? '/' + path : ''),
    headers: { authorization: 'Bearer ' + token },
    payload: { projectId: f.projectId, requirementId, ...payload },
  });
}
async function upload(bytes: Buffer) {
  const boundary = 'source' + newId();
  const response = await f.app.inject({
    method: 'POST',
    url: `/api/developer/requirements/resource-uploads?projectId=${f.projectId}&requirementId=${requirementId}&category=prototype`,
    headers: {
      authorization: 'Bearer ' + token,
      'content-type': 'multipart/form-data; boundary=' + boundary,
    },
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="source.html"\r\nContent-Type: text/html\r\n\r\n`,
      ),
      bytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
  expect(response.statusCode, response.body).toBe(200);
  return resourceUploadResponse.parse(response.json<unknown>());
}
beforeAll(async () => {
  f = await scopedFixture(new FakeStorage());
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  const pat = await f.app
    .get(DeveloperTokensService)
    .create(f.member, f.tenantId, { name: 'Source reading' });
  const session = await f.app.inject({
    method: 'POST',
    url: '/api/developer/token',
    headers: { authorization: 'Bearer ' + pat.token },
    payload: {},
  });
  token = sessionResponse.parse(session.json<unknown>()).accessToken;
  const created = await post('', {
    title: 'Source test',
    descriptionMd: 'Keep and revise resources.',
    priority: 'P2',
    idempotencyKey: newId(),
  });
  expect(created.statusCode, created.body).toBe(200);
  requirementId = createRequirementResponse.parse(created.json<unknown>()).id;
  const attachment = await upload(original);
  const context = requirementContextResponse.parse(
    (await post('context', { includeRelatedTasks: false })).json<unknown>(),
  );
  const mounted = await post('resources', {
    category: 'prototype',
    name: 'Original HTML',
    attachmentId: attachment.id,
    treeVersion: context.prds.treeVersion,
    idempotencyKey: newId(),
  });
  expect(mounted.statusCode, mounted.body).toBe(200);
  resource = createResourceResponse.parse(mounted.json<unknown>());
  snapshot = sourceSnapshotResponse.parse((await post('sources/query', {})).json<unknown>());
});
afterAll(async () => {
  if (!f) return;
  await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
  await f.cleanup();
});
const target = () => ({
  resourceId: resource.node.id,
  contentRevision: resource.node.contentRevision,
  category: 'prototype',
});

describe('developer source reads without platform AI', () => {
  it('downloads complete HTML above 1 MiB with its original BOM/hash and reads static semantics separately', async () => {
    const response = await post('resources/download', target());
    expect(response.statusCode, response.body.slice(0, 100)).toBe(200);
    expect(response.rawPayload).toEqual(original);
    expect(response.headers['x-content-sha256']).toBe(
      createHash('sha256').update(original).digest('hex'),
    );
    expect(response.headers['x-content-revision']).toBe(String(resource.node.contentRevision));
    const text = resourceTextResponse.parse(
      (await post('resources/text', target())).json<unknown>(),
    );
    expect(text.format).toBe('static_semantics');
    expect(text.text).toContain('保存资料');
    expect(text.text).not.toContain('secretCode');
  });

  it('rejects wrong revisions and foreign scope, and preserves original bytes after replacement', async () => {
    expect(
      (
        await post('resources/download', {
          ...target(),
          contentRevision: resource.node.contentRevision + 1,
        })
      ).statusCode,
    ).toBe(409);
    expect((await post('resources/download', { ...target(), projectId: newId() })).statusCode).toBe(
      404,
    );
    const attachment = await upload(
      Buffer.from('<!doctype html><html><body>Updated</body></html>'),
    );
    const context = requirementContextResponse.parse(
      (await post('context', { includeRelatedTasks: false })).json<unknown>(),
    );
    const result = await post('resources/replace', {
      resourceId: resource.node.id,
      expectedVersion: resource.node.version,
      treeVersion: context.prds.treeVersion,
      attachmentId: attachment.id,
      idempotencyKey: newId(),
    });
    expect(result.statusCode, result.body).toBe(200);
    expect((await post('resources/download', target())).statusCode).toBe(409);
    const historical = await post('resources/download', {
      ...target(),
      snapshotId: snapshot.snapshotId,
    });
    expect(historical.statusCode, historical.body.slice(0, 100)).toBe(200);
    expect(historical.rawPayload).toEqual(original);
  });

  it('pages more than 100 changes within a frozen upper revision without changing read progress', async () => {
    const current = await f.db.requirements.findUniqueOrThrow({ where: { id: requirementId } });
    const from = current.contentChangeRevision;
    await f.db.requirementContentChanges.createMany({
      data: Array.from({ length: 102 }, (_, index) => ({
        id: newId(),
        tenantId: f.tenantId,
        projectId: f.projectId,
        requirementId,
        revision: from + index + 1,
        sourceKind: 'requirement',
        action: 'update',
        changedFieldsJson: ['descriptionMd'],
        afterSnapshotId: snapshot.snapshotId,
        actorId: f.member.userId,
      })),
    });
    await f.db.requirements.update({
      where: { id: requirementId },
      data: { contentChangeRevision: from + 102 },
    });
    const first = sourceHistoryResponse.parse(
      (await post('changes/query', { fromRevision: from, limit: 100 })).json<unknown>(),
    );
    expect(first.items).toHaveLength(100);
    expect(first.pageInfo.hasMore).toBe(true);
    const second = sourceHistoryResponse.parse(
      (
        await post('changes/query', {
          fromRevision: from,
          toRevision: first.toRevision,
          afterRevision: first.pageInfo.nextAfterRevision,
          limit: 100,
        })
      ).json<unknown>(),
    );
    expect(second.items).toHaveLength(2);
    expect(second.pageInfo.hasMore).toBe(false);
    expect(await f.db.requirementChangeReads.count({ where: { requirementId } })).toBe(0);
    expect(
      (await post('changes/query', { fromRevision: from, toRevision: from + 103 })).statusCode,
    ).toBe(400);
  });

  it('rechecks membership and keeps retired AI/risk/report endpoints unavailable', async () => {
    await f.db.projectMembers.update({
      where: { projectId_userId: { projectId: f.projectId, userId: f.member.userId } },
      data: { status: 'removed' },
    });
    expect((await post('sources/query', {})).statusCode).toBe(404);
    for (const path of [
      '/ai/settings',
      `/projects/${f.projectId}/risks`,
      `/projects/${f.projectId}/weekly-reports`,
    ]) {
      const response = await f.app.inject({
        method: 'GET',
        url: `/api/tenants/${f.tenantId}` + path,
        headers: {
          authorization:
            'Bearer ' +
            (await f.app.get(AuthService).issueAccess(f.leader, f.tenantId)).accessToken,
        },
      });
      expect(response.statusCode).toBe(404);
    }
  });
});
