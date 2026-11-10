import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, stat, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Client, platformOrigin, preview } from '../public/skills/specflow/scripts/aiflow.mjs';
const run = promisify(execFile),
  pat = 'afp_' + 'a'.repeat(43);
let server, origin, directory, client, received, handler;
const identity = { userId: 'user', tenantId: 'tenant', personalTokenId: 'pat' };
const envelope = (data) => ({ success: true, code: 0, data });
const token = () => ({
  ...identity,
  accessToken: 'access',
  expiresAt: new Date(Date.now() + 900000).toISOString(),
});
const input = () => ({
  projectId: 'project',
  requirementId: 'req',
  sourceVersion: 0,
  expectedTasks: [],
  tasks: [{ title: 'Approved task' }],
  idempotencyKey: 'stable-key',
});
before(async () => {
  server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    const body = String(req.headers['content-type'] ?? '').startsWith('multipart/form-data')
      ? { multipart: raw.toString('utf8') }
      : JSON.parse(raw.toString());
    received.push({ path: req.url, body, auth: req.headers.authorization });
    const answer = await handler(req, body);
    if (answer.disconnect) {
      req.socket.destroy();
      return;
    }
    res.writeHead(answer.status ?? 200, { 'content-type': 'application/json', ...answer.headers });
    res.end(JSON.stringify(answer.body));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  origin = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(async () => {
  if (directory) await rm(directory, { force: true, recursive: true });
  directory = await mkdtemp(join(tmpdir(), 'specflow-client-'));
  client = new Client({ home: directory });
  received = [];
  handler = async (req) => ({
    body: envelope(
      req.url.endsWith('/token') ? token() : { tenant: { id: 'tenant' }, userId: 'user' },
    ),
  });
});
after(async () => {
  await new Promise((done) => server.close(done));
  if (directory) await rm(directory, { force: true, recursive: true });
});
test('accepts HTTPS origins or loopback only', () => {
  assert.equal(platformOrigin('https://example.com'), 'https://example.com');
  assert.equal(platformOrigin(origin), origin);
  for (const bad of [
    'http://example.com',
    'https://user:pass@example.com',
    'https://example.com/path',
    'https://example.com?x=1',
    'https://example.com/#x',
    'file:///tmp/a',
  ])
    assert.throws(() => platformOrigin(bad), /INVALID_PLATFORM_URL/);
});
test('login keeps secrets private and logout retains recovery journals', async () => {
  const result = await client.login(origin, pat);
  assert.ok(!JSON.stringify(result).includes(pat));
  assert.ok(!JSON.stringify(result).includes('accessToken'));
  assert.equal((await stat(client.credentials)).mode & 0o777, 0o600);
  assert.equal((await stat(directory)).mode & 0o777, 0o700);
  const payload = input(),
    approval = preview('import', payload).approval;
  const saved = await client.call('import', payload, approval);
  assert.ok(!(await readFile(saved.request, 'utf8')).includes(pat));
  await client.logout();
  await assert.rejects(readFile(client.credentials), { code: 'ENOENT' });
  await stat(saved.request);
});
test('preview enforces bounds and exact approval before any network request', async () => {
  const payload = input();
  assert.throws(
    () => preview('import', { ...payload, tasks: Array(9).fill({ title: 'x' }) }),
    /INVALID_IMPORT/,
  );
  assert.throws(
    () => preview('import', { ...payload, idempotencyKey: '' }),
    /IDEMPOTENCY_KEY_REQUIRED/,
  );
  const approval = preview('import', payload).approval;
  await assert.rejects(client.call('import', payload), /REVIEW_APPROVAL_REQUIRED/);
  await assert.rejects(
    client.call('import', { ...payload, sourceVersion: 1 }, approval),
    /REVIEW_APPROVAL_REQUIRED/,
  );
  assert.equal(received.length, 0);
});
test('expired access renews once and preserves original write parameters', async () => {
  await client.login(origin, pat);
  received = [];
  let writes = 0;
  handler = async (req) => {
    if (req.url.endsWith('/token'))
      return { body: envelope({ ...token(), accessToken: 'new-access' }) };
    if (++writes === 1) return { status: 401, body: { success: false, code: 1002 } };
    return { body: envelope({ createdTasks: [] }) };
  };
  const payload = input();
  await client.call('import', payload, preview('import', payload).approval);
  assert.deepEqual(
    received.map((r) => r.path),
    [
      '/api/developer/requirements/tasks',
      '/api/developer/token',
      '/api/developer/requirements/tasks',
    ],
  );
  assert.deepEqual(received[0].body, received[2].body);
  assert.equal(received[2].auth, 'Bearer new-access');
});
test('invalid PAT, permissions, conflicts, server errors and repeated expiry have bounded requests', async () => {
  await client.login(origin, pat);
  for (const [status, code] of [
    [401, 1001],
    [403, 1003],
    [409, 1012],
    [500, 1017],
  ]) {
    received = [];
    handler = async () => ({ status, body: { success: false, code } });
    await assert.rejects(
      client.call('whoami'),
      (error) => error.status === status && error.code === code,
    );
    assert.equal(received.length, 1);
  }
  received = [];
  handler = async (req) =>
    req.url.endsWith('/token')
      ? { body: envelope(token()) }
      : { status: 401, body: { success: false, code: 1002 } };
  await assert.rejects(client.call('whoami'), (error) => error.code === 1002);
  assert.equal(received.length, 3);
});
test('unknown writes persist exact recoverable request and enforce seven-day window', async () => {
  await client.login(origin, pat);
  received = [];
  handler = async () => ({ disconnect: true });
  const payload = input(),
    approval = preview('import', payload).approval;
  let request;
  await assert.rejects(client.call('import', payload, approval), (error) => {
    request = error.request;
    return error.message === 'NETWORK_RESULT_UNKNOWN';
  });
  assert.equal(received.length, 1);
  assert.deepEqual(JSON.parse(await readFile(request, 'utf8')).payload, payload);
  handler = async () => ({ body: envelope({ replayed: true }) });
  assert.equal((await client.resume(request, approval)).data.replayed, true);
  assert.deepEqual(received[0].body, received[1].body);
  const record = JSON.parse(await readFile(request, 'utf8'));
  assert.equal(record.outcome, 'acknowledged');
  record.createdAt = '2020-01-01T00:00:00Z';
  await writeFile(request, JSON.stringify(record));
  await assert.rejects(client.resume(request, approval), /REPLAY_WINDOW_EXCEEDED/);
});
test('another PAT cannot replay or silently replace parent identity', async () => {
  await client.login(origin, pat);
  const payload = input(),
    approval = preview('import', payload).approval;
  await client.call('import', payload, approval);
  const saved = JSON.parse(await readFile(client.credentials, 'utf8'));
  await writeFile(client.credentials, JSON.stringify({ ...saved, personalTokenId: 'other-pat' }));
  await assert.rejects(client.call('import', payload, approval), /LOCAL_IDEMPOTENCY_CONFLICT/);
  handler = async (req) =>
    req.url.endsWith('/token')
      ? { body: envelope(token()) }
      : { status: 401, body: { success: false, code: 1002 } };
  await assert.rejects(client.call('whoami'), /CREDENTIAL_IDENTITY_CHANGED/);
});
test('requirement pagination keeps adopted PRD and reads it only once', async () => {
  await client.login(origin, pat);
  received = [];
  handler = async (_req, body) => ({
    body: envelope({
      requirement: { version: 3 },
      prds: { document: body.resourceId ? 'read' : null },
      tasks: {
        items: [{ id: body.taskCursor ? 'second' : 'first', version: 1 }],
        total: 2,
        pageInfo: { hasMore: !body.taskCursor, nextCursor: body.taskCursor ? null : 'page2' },
      },
    }),
  });
  const all = await client.all('requirement', {
    projectId: 'project',
    requirementId: 'req',
    resourceId: 'prd',
    contentRevision: 1,
  });
  assert.equal(all.allPagesRead, true);
  assert.equal(all.data.tasks.items.length, 2);
  assert.equal(all.data.prds.document, 'read');
  assert.equal(received[1].body.resourceId, undefined);
});
test('unstable pagination cannot be reported as full coverage', async () => {
  await client.login(origin, pat);
  handler = async () => ({
    body: envelope({
      items: [{ id: 'duplicate' }],
      pageInfo: { hasMore: true, nextCursor: 'same' },
    }),
  });
  await assert.rejects(client.all('projects', {}), /PAGINATION_CHANGED/);
  let page = 0;
  handler = async () => ({
    body: envelope({
      requirement: { version: ++page },
      tasks: {
        items: [{ id: String(page) }],
        pageInfo: { hasMore: true, nextCursor: String(page) },
      },
    }),
  });
  await assert.rejects(client.all('requirement', {}), /SOURCE_CHANGED/);
  await assert.rejects(
    client.all('requirement', { includeRelatedTasks: false }),
    /INVALID_ALL_PAGES/,
  );
});
test('redirects never forward authorization; arbitrary paths are rejected', async () => {
  await client.login(origin, pat);
  received = [];
  handler = async () => ({ status: 307, headers: { location: origin + '/leaked' }, body: {} });
  await assert.rejects(client.call('whoami'), /NETWORK_RESULT_UNKNOWN/);
  assert.equal(received.length, 1);
  await assert.rejects(client.call('https://other.example'), /UNKNOWN_OPERATION/);
  await assert.rejects(client.call('__proto__'), /UNKNOWN_OPERATION/);
});
test('standalone CLI produces JSON and requires an interactive user for PAT', async () => {
  await client.login(origin, pat);
  const script = resolve('public/skills/specflow/scripts/aiflow.mjs');
  const env = { ...process.env, SPECFLOW_HOME: directory };
  const { stdout } = await run(process.execPath, [script, 'whoami'], { env, cwd: tmpdir() });
  assert.equal(JSON.parse(stdout).data.userId, 'user');
  assert.ok(!stdout.includes(pat));
  await assert.rejects(
    run(process.execPath, [script, 'login', '--url', origin], { env }),
    (error) =>
      error.code === 1 && JSON.parse(error.stderr).error === 'INTERACTIVE_TERMINAL_REQUIRED',
  );
  await assert.rejects(
    run(process.execPath, [script, 'login', '--url', origin, '--pat', pat], { env }),
    (error) => error.code === 1 && !error.stderr.includes(pat),
  );
});

test('concurrent commands cannot overwrite another payload under the same key', async () => {
  await client.login(origin, pat);
  received = [];
  const first = input(),
    second = { ...input(), sourceVersion: 1 };
  const results = await Promise.allSettled([
    client.call('import', first, preview('import', first).approval),
    client.call('import', second, preview('import', second).approval),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(received.length, 1);
  const successful = results.find((r) => r.status === 'fulfilled');
  const record = JSON.parse(await readFile(successful.value.request, 'utf8'));
  assert.deepEqual(record.payload, received[0].body);
});

test('unreadable private state prevents requests and malformed totals never report complete', async () => {
  await client.login(origin, pat);
  received = [];
  const { chmod } = await import('node:fs/promises');
  await chmod(client.credentials, 0o644);
  await assert.rejects(client.call('whoami'), /INSECURE_CONFIG_FILE/);
  assert.equal(received.length, 0);
  await chmod(client.credentials, 0o600);
  handler = async () => ({
    body: envelope({
      items: [{ id: 'one' }],
      total: 10,
      pageInfo: { hasMore: false, nextCursor: null },
    }),
  });
  await assert.rejects(client.all('projects', {}), /PAGINATION_CHANGED/);
});

test('defects are discovered across projects without a project filter and support pagination', async () => {
  await client.login(origin, pat);
  received = [];
  handler = async (_req, body) => ({
    body: envelope({
      items: [
        { id: body.cursor ? 'bug2' : 'bug1', projectId: body.cursor ? 'project2' : 'project1' },
      ],
      total: 2,
      pageInfo: { hasMore: !body.cursor, nextCursor: body.cursor ? null : 'next-defect' },
    }),
  });
  const result = await client.all('my-defects', {});
  assert.equal(result.allPagesRead, true);
  assert.equal(result.data.items.length, 2);
  assert.ok(received.every((r) => r.path === '/api/developer/defects/query' && !r.body.projectId));
});

test('defect closure and unverified success are rejected before network or journal writes', async () => {
  const base = { projectId: 'p', defectId: 'd', version: 0, idempotencyKey: 'defect-key' };
  for (const to of ['closed', 'reopened', 'ready_for_retest'])
    assert.throws(() => preview('defect-state', { ...base, to }), /INVALID_DEFECT_STATE/);
  for (const status of ['failed', 'skipped', 'unknown'])
    assert.throws(
      () =>
        preview('defect-fix', {
          ...base,
          result: 'fix_available',
          summaryMd: 'Fix',
          checks: [{ name: 'test', status }],
        }),
      /PASSED_CHECKS_REQUIRED/,
    );
  assert.throws(
    () => preview('defect-fix', { ...base, result: 'fix_available', summaryMd: 'Fix' }),
    /PASSED_CHECKS_REQUIRED/,
  );
  assert.throws(
    () =>
      preview('defect-fix', { ...base, result: 'fix_available', summaryMd: 'Fix', to: 'closed' }),
    /INVALID_DEFECT_FIX/,
  );
  assert.throws(
    () => preview('defect-state', { ...base, to: 'waiting_design' }),
    /INVALID_DEFECT_STATE/,
  );
  assert.equal(received.length, 0);
});

test('defect fix recovery keeps version/key/check evidence and only targets fix endpoint', async () => {
  await client.login(origin, pat);
  received = [];
  handler = async () => ({ disconnect: true });
  const payload = {
    projectId: 'p',
    defectId: 'd',
    version: 3,
    idempotencyKey: 'fix-key',
    result: 'fix_available',
    summaryMd: 'AI checks passed; human retest pending',
    checks: [{ name: 'Regression', status: 'passed', details: 'Actually executed' }],
  };
  const approval = preview('defect-fix', payload).approval;
  let request;
  await assert.rejects(client.call('defect-fix', payload, approval), (error) => {
    request = error.request;
    return error.message === 'NETWORK_RESULT_UNKNOWN';
  });
  handler = async () => ({ body: envelope({ status: 'ready_for_retest', closedAt: null }) });
  const restored = await client.resume(request, approval);
  assert.equal(restored.data.status, 'ready_for_retest');
  assert.equal(restored.data.closedAt, null);
  assert.deepEqual(
    received.map((r) => r.path),
    ['/api/developer/defects/fix', '/api/developer/defects/fix'],
  );
  assert.deepEqual(received[0].body, received[1].body);
});

test('authoring previews reject incomplete fields and bind uploads to file content', async () => {
  const base = { projectId: 'project', idempotencyKey: 'author-key' };
  assert.throws(() => preview('requirement-create', { ...base, title: '' }), /INVALID_REQUIREMENT/);
  assert.throws(
    () => preview('requirement-create', { ...base, title: '需求', priority: 'P9' }),
    /INVALID_REQUIREMENT/,
  );
  assert.ok(preview('requirement-create', { ...base, title: '需求', priority: 'P2' }).approval);
  const resource = {
    ...base,
    requirementId: 'req',
    category: 'prototype',
    name: '交互稿.html',
    attachmentId: 'att',
    treeVersion: 0,
  };
  assert.throws(() => preview('resource', { ...resource, name: '交互稿.md' }), /INVALID_RESOURCE/);
  assert.ok(preview('resource', resource).approval);
  const directory = await mkdtemp(join(tmpdir(), 'specflow-author-'));
  try {
    const file = join(directory, 'prd.md');
    await writeFile(file, '# PRD\n');
    const payload = {
      ...base,
      requirementId: 'req',
      category: 'prd',
      name: 'prd.md',
      filePath: file,
    };
    const first = preview('resource-upload', payload);
    await writeFile(file, '# Changed\n');
    const second = preview('resource-upload', payload);
    assert.notEqual(first.approval, second.approval);
    assert.notEqual(first.payload.fileSha256, second.payload.fileSha256);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('authoring writes target dedicated endpoints and never bypass approval', async () => {
  await client.login(origin, pat);
  received = [];
  handler = async () => ({ body: envelope({ id: 'created', version: 0, title: '需求' }) });
  const payload = {
    projectId: 'project',
    title: '需求',
    priority: 'P2',
    idempotencyKey: 'requirement-key',
  };
  const approval = preview('requirement-create', payload).approval;
  await assert.rejects(client.call('requirement-create', payload), /REVIEW_APPROVAL_REQUIRED/);
  const created = await client.call('requirement-create', payload, approval);
  assert.equal(created.data.id, 'created');
  assert.equal(received[0].path, '/api/developer/requirements');
  const resource = {
    projectId: 'project',
    requirementId: 'req',
    category: 'prd',
    name: 'a.md',
    attachmentId: 'att',
    treeVersion: 0,
    idempotencyKey: 'resource-key',
  };
  const resourceApproval = preview('resource', resource).approval;
  await assert.rejects(client.call('resource', resource), /REVIEW_APPROVAL_REQUIRED/);
  await client.call('resource', resource, resourceApproval);
  assert.equal(received[1].path, '/api/developer/requirements/resources');
});

test('resource upload sends one approved file and replays the recorded result', async () => {
  await client.login(origin, pat);
  received = [];
  handler = async () => ({ body: envelope({ id: 'attachment', originalName: 'prd.md' }) });
  const directory = await mkdtemp(join(tmpdir(), 'specflow-upload-'));
  try {
    const file = join(directory, 'prd.md');
    await writeFile(file, '# PRD\n');
    const payload = {
      projectId: 'project',
      requirementId: 'req',
      category: 'prd',
      name: 'prd.md',
      filePath: file,
      idempotencyKey: 'upload-key',
    };
    const approval = preview('resource-upload', payload).approval;
    await assert.rejects(client.uploadResource(payload), /REVIEW_APPROVAL_REQUIRED/);
    const first = await client.uploadResource(payload, approval);
    assert.equal(first.data.id, 'attachment');
    assert.equal(received.length, 1);
    assert.ok(received[0].path.startsWith('/api/developer/requirements/resource-uploads?'));
    assert.ok(received[0].body.multipart.includes('# PRD'));
    const replay = await client.uploadResource(payload, approval);
    assert.equal(replay.replayed, true);
    assert.equal(received.length, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('task plan reads and saves a single Markdown through dedicated REST', async () => {
  await client.login(origin, pat);
  await client.call('task-plan', { projectId: 'project', taskId: 'task' });
  assert.equal(received.at(-1).path, '/api/developer/tasks/technical-plan/query');
  const payload = {
    projectId: 'project',
    taskId: 'task',
    version: 0,
    contextHash: 'a'.repeat(64),
    bodyMd: '# Task-specific plan',
    idempotencyKey: 'task-plan-save',
  };
  const approved = preview('save-task-plan', payload);
  await client.call('save-task-plan', payload, approved.approval);
  assert.equal(received.at(-1).path, '/api/developer/tasks/technical-plan');
  assert.equal(received.at(-1).body.bodyMd, '# Task-specific plan');
  assert.throws(
    () => preview('save-task-plan', { ...payload, bodyMd: '' }),
    /INVALID_TECHNICAL_PLAN/,
  );
});

test('distributes only the complete SpecFlow Skill package', async () => {
  const { readdir } = await import('node:fs/promises');
  assert.deepEqual((await readdir(new URL('../public/skills/', import.meta.url))).sort(), [
    'specflow',
  ]);
  for (const file of ['SKILL.md', 'scripts/aiflow.mjs'])
    assert.ok((await stat(new URL('../public/skills/specflow/' + file, import.meta.url))).isFile());
});
