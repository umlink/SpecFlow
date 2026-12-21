import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import { FakeStorage } from './support/fake-storage.js';
import { prototypeZip } from './support/prototype-zip.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { AttachmentsService } from '../src/modules/attachments/attachments.service.js';
import { newId } from '../src/common/utils/id.js';
import {
  resourceTree,
  resourceMutation,
  previewTicket,
} from '../src/modules/requirements/dto/requirement-resources.dto.js';
import { attachmentSchema } from '../src/modules/attachments/dto/attachments.dto.js';
import { sourceSnapshotResponse } from '../src/modules/requirements/dto/requirement-changes.dto.js';
import { resourceTextResponse } from '../src/modules/developer-access/developer-sources.service.js';
let f: ScopedFixture, requirementId: string, developerToken: string;
const cloud = new FakeStorage(),
  previewOrigin = 'http://127.0.0.1:5174';
const archive = prototypeZip([
  {
    path: 'index.html',
    data: '<!doctype html><html><button id="save">保存</button><script type="module" src="assets/app.js"></script><link rel="stylesheet" href="assets/style.css"><img src="images/icon.svg"><a href="pages/detail.html">详情</a></html>',
  },
  {
    path: 'assets/app.js',
    data: 'import {value} from "./value.js"; document.querySelector("#save").onclick=()=>document.querySelector("#save").textContent=value;',
  },
  { path: 'assets/value.js', data: 'export const value="保存成功";' },
  { path: 'assets/style.css', data: 'button { color: rgb(20, 90, 40) }' },
  {
    path: 'images/icon.svg',
    data: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="4"/></svg>',
  },
  { path: 'pages/detail.html', data: '<!doctype html><html><body>详情页面</body></html>' },
]);
async function upload(bytes: Buffer, name = 'prototype.zip', developer = false) {
  const boundary = 'zip' + newId();
  const access = developer
    ? developerToken
    : (await f.app.get(AuthService).issueAccess(f.member, f.tenantId)).accessToken;
  return f.app.inject({
    method: 'POST',
    url: developer
      ? `/api/developer/requirements/resource-uploads?projectId=${f.projectId}&requirementId=${requirementId}&category=prototype`
      : `/api/tenants/${f.tenantId}/projects/${f.projectId}/requirements/${requirementId}/resource-uploads?category=prototype`,
    headers: {
      authorization: 'Bearer ' + access,
      'content-type': 'multipart/form-data; boundary=' + boundary,
    },
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${name.endsWith('.html') ? 'text/html' : 'application/octet-stream'}\r\n\r\n`,
      ),
      bytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
}
async function tree() {
  return resourceTree.parse(
    (
      await f.request(
        f.member,
        'GET',
        `/requirements/${requirementId}/resources?category=prototype`,
      )
    ).json<unknown>(),
  );
}
async function mount(id: string) {
  const result = await f.request(f.member, 'POST', `/requirements/${requirementId}/resources`, {
    category: 'prototype',
    nodeType: 'file',
    name: newId() + '.zip',
    attachmentId: id,
    treeVersion: (await tree()).treeVersion,
  });
  expect(result.statusCode, result.body).toBe(200);
  const resourceId = resourceMutation.parse(result.json<unknown>()).node.id;
  const node = (await tree()).items.find((node) => node.id === resourceId);
  if (!node) throw new Error('Missing persisted prototype');
  return node;
}
async function developer(path: string, payload: object) {
  return f.app.inject({
    method: 'POST',
    url: '/api/developer/requirements/' + path,
    headers: { authorization: 'Bearer ' + developerToken },
    payload: { projectId: f.projectId, requirementId, ...payload },
  });
}
async function open(node: { id: string; contentRevision: number }, entryPath?: string) {
  const minted = await f.request(
    f.member,
    'POST',
    `/requirements/${requirementId}/resources/${node.id}/preview-tickets`,
    { contentRevision: node.contentRevision, ...(entryPath ? { entryPath } : {}) },
  );
  expect(minted.statusCode, minted.body).toBe(200);
  const ticket = previewTicket.parse(minted.json<unknown>());
  return f.app.inject({
    method: 'POST',
    url: '/api/requirement-preview/render',
    headers: {
      host: new URL(previewOrigin).host,
      origin: f.app.get(ConfigService).get<string>('APP_ORIGIN'),
      'content-type': 'application/x-www-form-urlencoded',
    },
    payload: new URLSearchParams({
      ticket: ticket.ticket,
      ...(entryPath ? { entryPath } : {}),
    }).toString(),
  });
}
async function asset(url: string) {
  return f.app.inject({
    method: 'GET',
    url,
    headers: { host: new URL(previewOrigin).host, origin: 'null' },
  });
}
beforeAll(async () => {
  f = await scopedFixture(cloud);
  f.app.get(ConfigService).set('REQUIREMENT_PREVIEW_ORIGIN', previewOrigin);
  const r = await f.request(f.member, 'POST', '/requirements', {
    title: 'Bundle requirement',
    descriptionMd: '静态交互稿',
    priority: 'P2',
  });
  expect(r.statusCode, r.body).toBe(200);
  requirementId = z.object({ id: z.string() }).parse(r.json<unknown>()).id;
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { developerAccessEnabled: true },
  });
  const pat = await f.app
    .get(DeveloperTokensService)
    .create(f.member, f.tenantId, { name: 'Bundle author' });
  const session = await f.app.inject({
    method: 'POST',
    url: '/api/developer/token',
    headers: { authorization: 'Bearer ' + pat.token },
    payload: {},
  });
  developerToken = z.object({ accessToken: z.string() }).parse(session.json<unknown>()).accessToken;
});
afterAll(async () => {
  if (!f) return;
  await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
  await f.cleanup();
});
describe('private static prototype bundles, real HTTP/MySQL', () => {
  it('accepts webpage and developer ZIP uploads; serves scoped HTML, modules and images at stable relative paths', async () => {
    const uploaded = await upload(archive);
    expect(uploaded.statusCode, uploaded.body).toBe(200);
    const file = attachmentSchema.parse(uploaded.json<unknown>());
    expect(file.prototypeBundle?.entries).toEqual(['index.html', 'pages/detail.html']);
    const node = await mount(file.id);
    expect(node.prototypeBundle?.defaultEntry).toBe('index.html');
    const opened = await open(node);
    expect(opened.statusCode, opened.body).toBe(303);
    const location = String(opened.headers.location);
    const html = await asset(location);
    expect(html.statusCode, html.body).toBe(200);
    expect(html.body).toContain('assets/app.js');
    expect(html.headers['content-security-policy']).toContain('sandbox allow-scripts');
    expect(html.headers['content-security-policy']).not.toContain('allow-same-origin');
    const base = location.slice(0, location.lastIndexOf('/') + 1);
    for (const path of [
      'assets/app.js',
      'assets/value.js',
      'images/icon.svg',
      'pages/detail.html',
    ]) {
      const response = await asset(base + path);
      expect(response.statusCode, response.body).toBe(200);
      expect(response.headers['access-control-allow-origin']).toBe('*');
    }
    expect((await asset(base + 'missing.js')).statusCode).toBe(404);
    expect((await asset(base + '%2e%2e%2foutside.js')).statusCode).toBe(400);
    const text = await developer('resources/text', {
      resourceId: node.id,
      contentRevision: node.contentRevision,
      category: 'prototype',
    });
    expect(text.statusCode, text.body).toBe(200);
    expect(resourceTextResponse.parse(text.json<unknown>()).text).toContain('保存');
    const zip = await developer('resources/download', {
      resourceId: node.id,
      contentRevision: node.contentRevision,
      category: 'prototype',
    });
    expect(zip.statusCode).toBe(200);
    expect(zip.rawPayload).toEqual(archive);
    expect(zip.headers['content-disposition']).toContain('.zip');
    expect(zip.headers['x-content-sha256']).toBe(
      createHash('sha256').update(archive).digest('hex'),
    );
    expect((await upload(archive, 'prototype.zip', true)).statusCode).toBe(200);
  });
  // Stored RAR4, LZMA 7z and tar.gz fixtures each contain just demo/home.html.
  const tgz =
    'H4sIAAAAAAAC/+3SMQ6CQBAF0D2KJ2AXRCpi5UVIIKFwQ6J4fxcaE3tNjO81/2eaKWaqOE55ifOSp2pe8zV8QCq6tt2zeM+UmvrVt3mduuMpHFL4gsd9HW5lffhP/Xb086X8QB/3GgAAAAAAAAAAAPgFTyI+NI0AKAAA';
  it.each([
    [
      'rar',
      'UmFyIRoHAM+QcwAADQAAAAAAAADWZXQAgC4AEQAAABEAAAAC7YW5mAAAAAAUMA4AIAAAAGRlbW8vaG9tZS5odG1sPGh0bWw+RGVtbzwvaHRtbD4EsHsAAAcA',
    ],
    [
      '7z',
      'N3q8ryccAAO8+s/jGQAAAAAAAAB0AAAAAAAAAC+D6e4AHhoKhu9K1zEDlL2C7p8AjhF7//+qKAAAAQQGAAEJGQAHCwEAASMDAQEFXQAAgAAMEQAICgHthbmYAAAFAREfAGQAZQBtAG8ALwBoAG8AbQBlAC4AaAB0AG0AbAAAABQKAQBJQ/hTN4zdARIKAQBJQ/hTN4zdARMKAQBJQ/hTN4zdARUGAQAggLaBAAA=',
    ],
    ['tar.gz', tgz],
    ['tgz', tgz],
  ])(
    'opens a single nested page and preserves the original %s archive',
    async (extension, fixture) => {
      const bytes = Buffer.from(fixture, 'base64');
      const uploaded = await upload(bytes, 'demo.' + extension, true);
      expect(uploaded.statusCode, uploaded.body).toBe(200);
      const node = await mount(attachmentSchema.parse(uploaded.json<unknown>()).id);
      expect(node.prototypeBundle?.defaultEntry).toBe('demo/home.html');
      const preview = await open(node);
      expect(preview.statusCode, preview.body).toBe(303);
      expect((await asset(String(preview.headers.location))).body).toContain('Demo');
      const target = {
        resourceId: node.id,
        contentRevision: node.contentRevision,
        category: 'prototype',
      };
      const text = await developer('resources/text', target);
      expect(text.statusCode, text.body).toBe(200);
      expect(resourceTextResponse.parse(text.json<unknown>()).text).toContain('Demo');
      const original = await developer('resources/download', target);
      expect(original.rawPayload).toEqual(bytes);
      expect(original.headers['content-disposition']).toContain(
        extension === 'tgz' ? 'tar.gz' : extension,
      );
    },
  );

  // Small archives with 原型/首页.html and 原型/资源.css (7z and three tar header formats).
  it.each([
    [
      'chinese.7z',
      'N3q8ryccAAMJixDajQAAAAAAAAAgAAAAAAAAADRTJJAAHhoKhu9K1z0hMBtecZ5Byp7hpbIj///VfQAAAACBMweuD8/Hr2gP6+qeAQ1iA43TTEI/DpPW6FgLNdRKSd+UoKdqPIpAqEvC3TtQODC0AqB4B2GiznujLVm1gWkTr2PEilA0nerdum606RmDfmTcq7FNQLKa/KGOKWQJPdtPBOikXasqNip///V+9AAXBhwBCXEABwsBAAEjAwEBBV0AAIAADHwKAZSyT/cAAA==',
    ],
    [
      'pax.tar.gz',
      'H4sIAAAAAAAC/+3VvwqCQADH8Zt7Cp/g7jxNISobG3sFU6HBMNSgiLa2IJoai5bewKX3MfItShvCwlH74++zeLjccPz4UkZZb2DO+o5pOz4pBX8o+nKuKM9z+l/mQpaJNCMVmAah6d+vJ/UkdGlihqNOvDnE+zVLTrvkGNFROHYbBP6fYTDDyN67vDvSUWuqWrx/IfL757rS1InEsf/StdOn7/Yd1/XaLDtjE3VCv6L/4r3/HP2vpP9arv/XaHU5b6kVBMh/jfp/f2/ywf7L+mv/BUf/KzH07PnC8lzPb/mOvcQgAAAAAAAAAAAAAAAAftwNm+lAmgAoAAA=',
    ],
    [
      'gnu.tar.gz',
      'H4sIAAAAAAAC/+3TsQqCUBSA4fsoPoFer5IQ0txrlAoNNy6oDRFtbUE0NRYtvYFL72PkW6Q2BM5hhP+3nMNZD395uJTnvVPdTtW1sBf5Uouvk7WR77ez1p1SKvXZm7vruSoQlhQ9WGX5LLUsMVBh8/LJNNHahE67CwxI+e7/Wewe96MdZZn4Qf9u0OlfBZ5P/32Ym3i9iYw26ThN4i1BAAAAAAAAAAAAAAAA/JkX55xv+QAoAAA=',
    ],
    [
      'ustar.tgz',
      'H4sIAAAAAAAC/+3TsQqCQBjA8XuUnkBPEw9CmnuNUqHh4kBtiGhzC6KpsWjpDVx6HyPfIrUhcA4j/P+W7+Nbbjj+5eFSnvd2dTtV18JaZistvk7WfM9rZ607pXTdz97cnbHjKzGSogfrNJsn9fNimILmy6ezWGsT2O0uMCDlu/9nkT/uRytMU/GD/h3V6d9VyqP/PixMtNmGRptkksTRjiAAAAAAAAAAAAAAAAD+zAsvKx0JACgAAA==',
    ],
  ])('keeps Chinese entry and asset paths in %s', async (filename, fixture) => {
    const uploaded = await upload(Buffer.from(fixture, 'base64'), filename);
    expect(uploaded.statusCode, uploaded.body).toBe(200);
    const file = attachmentSchema.parse(uploaded.json<unknown>());
    expect(file.prototypeBundle?.defaultEntry).toBe('原型/首页.html');
    const opened = await open(await mount(file.id));
    const location = String(opened.headers.location);
    expect(decodeURIComponent(location)).toMatch(/原型\/首页\.html$/u);
    expect((await asset(location)).body).toContain('Hello');
    const css = await asset(
      location.slice(0, location.lastIndexOf('/') + 1) + encodeURIComponent('资源.css'),
    );
    expect(css.statusCode, css.body).toBe(200);
    expect(css.headers['content-type']).toContain('text/css');
  });
  it('keeps unflagged CP437 and GB18030 ZIP names', async () => {
    const uploaded = await upload(
      prototypeZip([
        { path: Buffer.from('636166822e68746d6c', 'hex'), data: '<html>Paris</html>' },
        { path: Buffer.from('cad7d2b32e68746d6c', 'hex'), data: '<html>Home</html>' },
      ]),
    );
    expect(uploaded.statusCode, uploaded.body).toBe(200);
    expect(attachmentSchema.parse(uploaded.json<unknown>()).prototypeBundle?.entries).toEqual([
      'café.html',
      '首页.html',
    ]);
  });

  it('normalizes Windows paths and skips system files and README in a ZIP', async () => {
    const uploaded = await upload(
      prototypeZip([
        { path: '__MACOSX/._home.html', data: 'junk' },
        { path: '.DS_Store', data: 'junk' },
        { path: 'README.md', data: 'notes' },
        { path: '页面\\首页.html', data: '<html>Demo</html>' },
      ]),
    );
    expect(uploaded.statusCode, uploaded.body).toBe(200);
    expect(attachmentSchema.parse(uploaded.json<unknown>()).prototypeBundle).toEqual({
      entries: ['页面/首页.html'],
      defaultEntry: '页面/首页.html',
    });
  });
  it('rejects damaged archives, wrong extensions and unsafe TAR paths before storage', async () => {
    const before = cloud.objects.size;
    for (const [name, bytes] of [
      ['demo.zip', archive.subarray(0, 12)],
      ['demo.7z', archive],
      ['demo.rar', Buffer.from('526172211a0700', 'hex')],
      [
        'demo.tgz',
        Buffer.from(
          'H4sIAAAAAAAC/+3RMQrCQBQE0D2KJ9isErJNsPIiFoEULgGT3N91G8FeQXyvmWGaX/wYu3kpU5y3cgsfkqqh71tW75nS6fjqbc95yOGQwhfs63a915PhP43Px58vU1nGrtUAAAAAAAAAAADAL3gA8FzX1gAoAAA=',
          'base64',
        ),
      ],
    ] as const) {
      const response = await upload(bytes, name);
      expect(response.statusCode, response.body).toBe(400);
    }
    expect(cloud.objects.size).toBe(before);
  });
  it('opens the sole root HTML page ahead of nested application indexes', async () => {
    const uploaded = await upload(
      prototypeZip([
        { path: 'B端后台原型/index.html', data: '<html>Admin</html>' },
        { path: 'C端交互原型/detail.html', data: '<html>Detail</html>' },
        { path: 'C端交互原型/index.html', data: '<html>Client</html>' },
        { path: '原型预览入口.html', data: '<html>Landing</html>' },
      ]),
    );
    expect(uploaded.statusCode, uploaded.body).toBe(200);
    const file = attachmentSchema.parse(uploaded.json<unknown>());
    expect(file.prototypeBundle?.defaultEntry).toBe('原型预览入口.html');
    const node = await mount(file.id);
    const opened = await open(node);
    expect(opened.statusCode, opened.body).toBe(303);
    expect((await asset(String(opened.headers.location))).body).toContain('Landing');
  });
  it('requires an explicit HTML entry for ambiguous pages; keeps existing HTML uploads usable', async () => {
    const uploaded = await upload(
      prototypeZip([
        { path: 'pages/first.html', data: '<html>First</html>' },
        { path: 'pages/second.html', data: '<html>Second</html>' },
      ]),
    );
    expect(uploaded.statusCode, uploaded.body).toBe(200);
    const node = await mount(attachmentSchema.parse(uploaded.json<unknown>()).id);
    expect(
      (
        await f.request(
          f.member,
          'POST',
          `/requirements/${requirementId}/resources/${node.id}/preview-tickets`,
          { contentRevision: node.contentRevision },
        )
      ).statusCode,
    ).toBe(400);
    const selected = await open(node, 'pages/second.html');
    expect(selected.statusCode).toBe(303);
    expect((await asset(String(selected.headers.location))).body).toContain('Second');
    const html = await upload(
      Buffer.from('<!doctype html><html>Existing HTML</html>'),
      'prototype.html',
    );
    expect(html.statusCode).toBe(200);
    const htmlNode = await mount(attachmentSchema.parse(html.json<unknown>()).id);
    const preview = await open(htmlNode);
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.body).toContain('Existing HTML');
  });
  it('revokes every asset after membership removal, expiry or replacement; keeps the old ZIP and sources readable through history', async () => {
    const file = attachmentSchema.parse((await upload(archive)).json<unknown>()),
      node = await mount(file.id);
    const saved = sourceSnapshotResponse.parse(
      (await developer('sources/query', {})).json<unknown>(),
    );
    const opened = await open(node);
    const location = String(opened.headers.location);
    await f.db.projectMembers.update({
      where: { projectId_userId: { projectId: f.projectId, userId: f.member.userId } },
      data: { status: 'removed' },
    });
    expect((await asset(location)).statusCode).toBe(404);
    await f.db.projectMembers.update({
      where: { projectId_userId: { projectId: f.projectId, userId: f.member.userId } },
      data: { status: 'active' },
    });
    await f.db.requirementPreviewTickets.updateMany({
      where: { resourceId: node.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await asset(location)).statusCode).toBe(403);
    const again = await open(node),
      oldLocation = String(again.headers.location);
    const html = attachmentSchema.parse(
      (await upload(Buffer.from('<html>New version</html>'), 'new.html')).json<unknown>(),
    );
    const replaced = await f.request(
      f.member,
      'POST',
      `/requirements/${requirementId}/resources/${node.id}/replace`,
      { version: node.version, treeVersion: (await tree()).treeVersion, attachmentId: html.id },
    );
    expect(replaced.statusCode, replaced.body).toBe(200);
    expect((await asset(oldLocation)).statusCode).toBe(403);
    const target = {
      resourceId: node.id,
      contentRevision: node.contentRevision,
      category: 'prototype',
      snapshotId: saved.snapshotId,
    };
    const old = await developer('resources/download', target);
    expect(old.statusCode, old.body).toBe(200);
    expect(old.rawPayload).toEqual(archive);
    const oldText = await developer('resources/text', {
      ...target,
      entryPath: 'pages/detail.html',
    });
    expect(oldText.statusCode, oldText.body).toBe(200);
    expect(resourceTextResponse.parse(oldText.json<unknown>()).text).toContain('详情页面');
  });
  it('rejects unsafe archives before storage and leaves a durable cleanup intent for a partial asset upload', async () => {
    const before = cloud.objects.size;
    for (const files of [
      [{ path: '../index.html', data: '<html>x</html>' }],
      [{ path: 'index.html', data: 'x', mode: 0xa1ff }],
      [
        { path: 'index.html', data: '<html>x</html>' },
        { path: 'run.sh', data: 'echo x' },
      ],
      [{ path: 'index.html', data: 'x', declaredSize: 21 * 1024 * 1024 }],
      [{ path: 'only.js', data: 'console.log(1)' }],
    ])
      expect((await upload(prototypeZip(files))).statusCode).toBe(400);
    expect(cloud.objects.size).toBe(before);
    const original = cloud.upload.bind(cloud);
    const spy = vi.spyOn(cloud, 'upload').mockImplementation(async (key, ...args) => {
      if (key.endsWith('/bundle/1')) throw new Error('Upload interrupted');
      await original(key, ...args);
    });
    const result = await upload(archive);
    expect(result.statusCode).toBe(503);
    spy.mockRestore();
    const row = await f.db.attachments.findFirstOrThrow({
      where: { tenantId: f.tenantId, status: 'deleted' },
      orderBy: { createdAt: 'desc' },
    });
    expect(await f.db.jobs.count({ where: { dedupeKey: 'attachment.delete.' + row.id } })).toBe(1);
    await f.db.attachments.update({
      where: { id: row.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const job = await f.db.jobs.findUniqueOrThrow({
      where: { dedupeKey: 'attachment.delete.' + row.id },
    });
    const runToken = newId();
    await f.db.jobs.update({
      where: { id: job.id },
      data: { status: 'running', runToken, leaseExpiresAt: new Date(Date.now() + 60000) },
    });
    const action = await f.app
      .get(AttachmentsService)
      .handlers()
      .attachment_delete_retry.run(
        { attachmentId: row.id },
        { id: job.id, runToken, signal: new AbortController().signal },
      );
    if (action) await f.db.$transaction(action);
    expect([...cloud.objects.keys()].some((key) => key.startsWith(row.storageKey))).toBe(false);
  });
});
