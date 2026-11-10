#!/usr/bin/env node
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, lstat, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const routes = Object.freeze({
  whoami: '/context',
  projects: '/projects/query',
  requirements: '/requirements/query',
  requirement: '/requirements/context',
  task: '/tasks/context',
  'task-plan': '/tasks/technical-plan/query',
  'save-task-plan': '/tasks/technical-plan',
  'my-tasks': '/tasks/query',
  'my-defects': '/defects/query',
  defect: '/defects/context',
  'defect-state': '/defects/state',
  'defect-fix': '/defects/fix',
  comments: '/comments/query',
  history: '/status-history/query',
  import: '/requirements/tasks',
  'requirement-create': '/requirements',
  resource: '/requirements/resources',
  state: '/tasks/state',
  complete: '/tasks/complete',
});
const writes = new Set([
  'save-task-plan',
  'import',
  'requirement-create',
  'resource',
  'resource-upload',
  'state',
  'complete',
  'defect-state',
  'defect-fix',
]);
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const hash = (value) => createHash('sha256').update(value).digest('hex');
const encode = (value) => JSON.stringify(value);
const fail = (code) => {
  throw new Error(code);
};
export function platformOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail('INVALID_PLATFORM_URL');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/'
  )
    fail('INVALID_PLATFORM_URL');
  return url.origin;
}
export function preview(operation, payload) {
  if (!writes.has(operation) || !object(payload)) fail('INVALID_WRITE_OPERATION');
  if (!/^[\x21-\x7e]{1,64}$/.test(payload.idempotencyKey ?? '')) fail('IDEMPOTENCY_KEY_REQUIRED');
  if (typeof payload.projectId !== 'string') fail('PROJECT_REQUIRED');
  if (
    operation === 'import' &&
    (!Array.isArray(payload.tasks) ||
      payload.tasks.length < 1 ||
      payload.tasks.length > 8 ||
      !Array.isArray(payload.expectedTasks) ||
      payload.expectedTasks.length > 1000 ||
      !Number.isInteger(payload.sourceVersion))
  )
    fail('INVALID_IMPORT');
  if (
    ['state', 'complete'].includes(operation) &&
    (typeof payload.taskId !== 'string' || !Number.isInteger(payload.expectedVersion))
  )
    fail('INVALID_TASK_WRITE');
  if (
    operation === 'save-task-plan' &&
    (typeof payload.taskId !== 'string' ||
      !Number.isInteger(payload.version) ||
      !/^[a-f0-9]{64}$/.test(payload.contextHash ?? '') ||
      typeof payload.bodyMd !== 'string' ||
      !payload.bodyMd.trim())
  )
    fail('INVALID_TECHNICAL_PLAN');
  if (operation === 'state' && !['todo', 'in_progress', 'blocked'].includes(payload.to))
    fail('INVALID_TASK_STATE');
  if (operation === 'complete' && (typeof payload.summary !== 'string' || !payload.summary.trim()))
    fail('SUMMARY_REQUIRED');
  if (
    ['defect-state', 'defect-fix'].includes(operation) &&
    (typeof payload.defectId !== 'string' ||
      !Number.isInteger(payload.version) ||
      payload.version < 0)
  )
    fail('INVALID_DEFECT_WRITE');
  if (
    operation === 'defect-state' &&
    (!['in_progress', 'waiting_design'].includes(payload.to) ||
      (payload.to === 'waiting_design' &&
        (payload.resolution !== 'design_change_required' ||
          typeof payload.reasonMd !== 'string' ||
          !payload.reasonMd.trim())))
  )
    fail('INVALID_DEFECT_STATE');
  if (operation === 'defect-fix') {
    const allowed = new Set([
      'projectId',
      'defectId',
      'version',
      'idempotencyKey',
      'result',
      'summaryMd',
      'checks',
      'commitSha',
      'branch',
      'pullRequestUrl',
      'ciRunUrl',
      'clientName',
    ]);
    if (
      Object.keys(payload).some((key) => !allowed.has(key)) ||
      !['fix_available', 'not_fixed'].includes(payload.result) ||
      typeof payload.summaryMd !== 'string' ||
      !payload.summaryMd.trim() ||
      payload.summaryMd.length > 10000 ||
      (payload.checks !== undefined &&
        (!Array.isArray(payload.checks) || payload.checks.length > 20))
    )
      fail('INVALID_DEFECT_FIX');
    if (
      payload.result === 'fix_available' &&
      (!Array.isArray(payload.checks) ||
        !payload.checks.length ||
        payload.checks.some(
          (check) =>
            !object(check) ||
            check.status !== 'passed' ||
            typeof check.name !== 'string' ||
            !check.name.trim(),
        ))
    )
      fail('PASSED_CHECKS_REQUIRED');
  }
  if (operation === 'requirement-create') {
    if (
      typeof payload.title !== 'string' ||
      !payload.title.trim() ||
      payload.title.length > 200 ||
      (payload.descriptionMd != null && typeof payload.descriptionMd !== 'string') ||
      (payload.acceptanceCriteriaMd != null && typeof payload.acceptanceCriteriaMd !== 'string') ||
      (payload.priority != null && !['P0', 'P1', 'P2', 'P3'].includes(payload.priority))
    )
      fail('INVALID_REQUIREMENT');
  }
  if (operation === 'resource') {
    if (
      !['prd', 'prototype'].includes(payload.category) ||
      typeof payload.name !== 'string' ||
      !payload.name.trim() ||
      typeof payload.attachmentId !== 'string' ||
      !Number.isInteger(payload.treeVersion) ||
      payload.treeVersion < 0 ||
      (payload.category === 'prd' && !payload.name.toLowerCase().endsWith('.md')) ||
      (payload.category === 'prototype' && !payload.name.toLowerCase().endsWith('.html'))
    )
      fail('INVALID_RESOURCE');
  }
  let uploadMeta;
  if (operation === 'resource-upload') {
    if (
      !['prd', 'prototype'].includes(payload.category) ||
      typeof payload.name !== 'string' ||
      !payload.name.trim() ||
      typeof payload.requirementId !== 'string' ||
      typeof payload.filePath !== 'string' ||
      (payload.category === 'prd' && !payload.name.toLowerCase().endsWith('.md')) ||
      (payload.category === 'prototype' && !payload.name.toLowerCase().endsWith('.html')) ||
      (payload.category === 'prd' && !payload.filePath.toLowerCase().endsWith('.md')) ||
      (payload.category === 'prototype' && !payload.filePath.toLowerCase().endsWith('.html'))
    )
      fail('INVALID_RESOURCE_UPLOAD');
    let info;
    try {
      info = statSync(payload.filePath);
      if (!info.isFile()) fail('INVALID_RESOURCE_UPLOAD');
      uploadMeta = { fileSha256: hash(readFileSync(payload.filePath)), sizeBytes: info.size };
    } catch (error) {
      if (error.message === 'INVALID_RESOURCE_UPLOAD') throw error;
      fail('FILE_UNREADABLE');
    }
    const limit = payload.category === 'prd' ? 1024 * 1024 : 5 * 1024 * 1024;
    if (uploadMeta.sizeBytes <= 0 || uploadMeta.sizeBytes > limit) fail('FILE_TOO_LARGE');
  }
  if (
    Buffer.byteLength(encode(payload)) >
    (operation === 'requirement-create' ? 512 : operation === 'save-task-plan' ? 128 : 100) * 1024
  )
    fail('INPUT_TOO_LARGE');
  const approvalPayload = uploadMeta
    ? {
        projectId: payload.projectId,
        requirementId: payload.requirementId,
        category: payload.category,
        name: payload.name,
        idempotencyKey: payload.idempotencyKey,
        ...uploadMeta,
      }
    : payload;
  return {
    operation,
    payload: uploadMeta ? { ...payload, ...uploadMeta } : payload,
    approval: hash(encode({ operation, payload: approvalPayload })),
  };
}
async function privateDirectory(path) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const info = await lstat(path);
  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    (process.platform !== 'win32' && info.mode & 0o077)
  )
    fail('INSECURE_CONFIG_DIRECTORY');
}
async function privateRead(path) {
  const info = await lstat(path);
  if (
    !info.isFile() ||
    info.isSymbolicLink() ||
    (process.platform !== 'win32' && info.mode & 0o077)
  )
    fail('INSECURE_CONFIG_FILE');
  return JSON.parse(await readFile(path, 'utf8'));
}
async function save(path, value) {
  await privateDirectory(dirname(path));
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, encode(value), { flag: 'wx', mode: 0o600 });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}
export class Client {
  constructor({
    home = process.env.SPECFLOW_HOME ?? join(homedir(), '.config', 'aiflow-specflow'),
    fetchImpl = fetch,
  } = {}) {
    this.home = resolve(home);
    this.fetch = fetchImpl;
    this.credentials = join(this.home, 'credentials.json');
  }
  async wire(origin, path, bearer, payload) {
    let response;
    try {
      response = await this.fetch(platformOrigin(origin) + '/api/developer' + path, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(35000),
        headers: {
          authorization: 'Bearer ' + bearer,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: encode(payload),
      });
    } catch {
      fail('NETWORK_RESULT_UNKNOWN');
    }
    return this.parse(response);
  }
  async parse(response) {
    // Bound the stream rather than trusting Content-Length from a proxy.
    const chunks = [];
    let size = 0;
    if (!response.body) fail('INVALID_RESPONSE');
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > 2 * 1024 * 1024) fail('RESPONSE_TOO_LARGE');
      chunks.push(chunk);
    }
    let value;
    try {
      value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      fail('INVALID_RESPONSE');
    }
    if (!object(value) || typeof value.code !== 'number' || typeof value.success !== 'boolean')
      fail('INVALID_RESPONSE');
    if (!response.ok || value.success !== true || value.code !== 0) {
      const error = new Error('API_REJECTED');
      error.status = response.status;
      error.code = value.code;
      error.requestId = typeof value.requestId === 'string' ? value.requestId : undefined;
      throw error;
    }
    return value.data;
  }
  async wireUpload(origin, path, bearer, body) {
    let response;
    try {
      response = await this.fetch(platformOrigin(origin) + '/api/developer' + path, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(35000),
        headers: { authorization: 'Bearer ' + bearer, accept: 'application/json' },
        body,
      });
    } catch {
      fail('NETWORK_RESULT_UNKNOWN');
    }
    return this.parse(response);
  }
  async exchange(origin, pat) {
    const data = await this.wire(origin, '/token', pat, {});
    if (
      !object(data) ||
      typeof data.accessToken !== 'string' ||
      !Number.isFinite(Date.parse(data.expiresAt)) ||
      !['userId', 'tenantId', 'personalTokenId'].every((key) => typeof data[key] === 'string')
    )
      fail('INVALID_TOKEN_RESPONSE');
    return data;
  }
  async login(url, pat) {
    const origin = platformOrigin(url);
    if (!/^afp_[A-Za-z0-9_-]{43}$/.test(pat)) fail('INVALID_PAT');
    const session = await this.exchange(origin, pat);
    const identity = await this.wire(origin, routes.whoami, session.accessToken, {});
    await save(this.credentials, { origin, pat, ...session });
    return { origin, identity, expiresAt: session.expiresAt };
  }
  async logout() {
    await privateDirectory(this.home);
    await rm(this.credentials, { force: true });
    return { loggedOut: true, remotePatRevoked: false };
  }
  async session() {
    await privateDirectory(this.home);
    let saved;
    try {
      saved = await privateRead(this.credentials);
    } catch (error) {
      if (error.code === 'ENOENT') fail('LOGIN_REQUIRED');
      throw error;
    }
    if (
      !object(saved) ||
      typeof saved.pat !== 'string' ||
      typeof saved.accessToken !== 'string' ||
      !['userId', 'tenantId', 'personalTokenId'].every((key) => typeof saved[key] === 'string')
    )
      fail('INVALID_CREDENTIALS');
    platformOrigin(saved.origin);
    return saved;
  }
  async renew(saved) {
    const next = await this.exchange(saved.origin, saved.pat);
    if (['userId', 'tenantId', 'personalTokenId'].some((key) => next[key] !== saved[key]))
      fail('CREDENTIAL_IDENTITY_CHANGED');
    const updated = { ...saved, ...next };
    await save(this.credentials, updated);
    return updated;
  }
  async authorized(operation, payload, saved) {
    try {
      return await this.wire(saved.origin, routes[operation], saved.accessToken, payload);
    } catch (error) {
      // Numeric AUTH_EXPIRED only; never renew on invalid PAT, 403, conflicts or unknown results.
      if (error.status !== 401 || error.code !== 1002) throw error;
      const renewed = await this.renew(saved);
      return this.wire(renewed.origin, routes[operation], renewed.accessToken, payload);
    }
  }
  async authorizedUpload(payload, saved) {
    const send = async (session) => {
      let content;
      try {
        content = readFileSync(payload.filePath);
      } catch {
        fail('FILE_UNREADABLE');
      }
      // The approval binds the previewed bytes, not just the path.
      if (hash(content) !== payload.fileSha256) fail('FILE_CHANGED');
      const form = new FormData();
      form.append(
        'file',
        new Blob([content], {
          type: payload.category === 'prd' ? 'text/markdown' : 'text/html',
        }),
        payload.name,
      );
      const query = new URLSearchParams({
        projectId: payload.projectId,
        requirementId: payload.requirementId,
        category: payload.category,
      });
      return this.wireUpload(
        session.origin,
        '/requirements/resource-uploads?' + query.toString(),
        session.accessToken,
        form,
      );
    };
    try {
      return await send(saved);
    } catch (error) {
      // Numeric AUTH_EXPIRED only; never renew on invalid PAT, 403, conflicts or unknown results.
      if (error.status !== 401 || error.code !== 1002) throw error;
      return send(await this.renew(saved));
    }
  }
  async uploadResource(payload = {}, approval) {
    if (!object(payload)) fail('INVALID_INPUT');
    const checked = preview('resource-upload', payload);
    if (approval !== checked.approval) fail('REVIEW_APPROVAL_REQUIRED');
    const saved = await this.session();
    const journal = join(this.home, 'requests', hash(payload.idempotencyKey) + '.json');
    let record = {
      ...checked,
      origin: saved.origin,
      personalTokenId: saved.personalTokenId,
      createdAt: new Date().toISOString(),
      outcome: 'unknown',
    };
    await privateDirectory(dirname(journal));
    try {
      await writeFile(journal, encode(record), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const previous = await privateRead(journal);
      if (
        previous.origin !== record.origin ||
        previous.personalTokenId !== record.personalTokenId ||
        previous.approval !== checked.approval
      )
        fail('LOCAL_IDEMPOTENCY_CONFLICT');
      if (
        !Number.isFinite(Date.parse(previous.createdAt)) ||
        Date.now() - Date.parse(previous.createdAt) > 7 * 86400000
      )
        fail('REPLAY_WINDOW_EXCEEDED');
      if (previous.outcome === 'acknowledged' && previous.result)
        return { data: previous.result, request: journal, replayed: true };
      record = previous;
    }
    try {
      const data = await this.authorizedUpload(checked.payload, saved);
      await save(journal, { ...record, outcome: 'acknowledged', result: data });
      return { data, request: journal };
    } catch (error) {
      error.request = journal;
      throw error;
    }
  }
  async call(operation, payload = {}, approval) {
    if (!Object.hasOwn(routes, operation) || !object(payload)) fail('UNKNOWN_OPERATION');
    if (
      Buffer.byteLength(encode(payload)) >
      (operation === 'requirement-create' ? 512 : operation === 'save-task-plan' ? 128 : 100) * 1024
    )
      fail('INPUT_TOO_LARGE');
    let checked;
    if (writes.has(operation)) {
      checked = preview(operation, payload);
      if (approval !== checked.approval) fail('REVIEW_APPROVAL_REQUIRED');
    }
    const saved = await this.session();
    let journal, record;
    if (checked) {
      journal = join(this.home, 'requests', hash(payload.idempotencyKey) + '.json');
      record = {
        ...checked,
        origin: saved.origin,
        personalTokenId: saved.personalTokenId,
        createdAt: new Date().toISOString(),
        outcome: 'unknown',
      };
      // Exclusive creation prevents concurrent commands with the same key from
      // overwriting each other's recovery parameters before the API rejects them.
      await privateDirectory(dirname(journal));
      try {
        await writeFile(journal, encode(record), { flag: 'wx', mode: 0o600 });
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        const previous = await privateRead(journal);
        if (
          previous.origin !== record.origin ||
          previous.personalTokenId !== record.personalTokenId ||
          previous.approval !== checked.approval
        )
          fail('LOCAL_IDEMPOTENCY_CONFLICT');
        if (
          !Number.isFinite(Date.parse(previous.createdAt)) ||
          Date.now() - Date.parse(previous.createdAt) > 7 * 86400000
        )
          fail('REPLAY_WINDOW_EXCEEDED');
        record = previous;
      }
    }
    try {
      const data = await this.authorized(operation, payload, saved);
      if (journal) await save(journal, { ...record, outcome: 'acknowledged' });
      return { data, ...(journal ? { request: journal } : {}) };
    } catch (error) {
      if (journal) error.request = journal;
      throw error;
    }
  }
  async resume(path, approval) {
    const location = resolve(path);
    if (dirname(location) !== join(this.home, 'requests')) fail('INVALID_REQUEST_PATH');
    const record = await privateRead(location);
    if (record.operation === 'resource-upload')
      return this.uploadResource(record.payload, approval);
    return this.call(record.operation, record.payload, approval);
  }
  async all(operation, payload) {
    if (
      ![
        'projects',
        'requirements',
        'requirement',
        'my-tasks',
        'my-defects',
        'comments',
        'history',
      ].includes(operation) ||
      payload.cursor ||
      payload.taskCursor ||
      payload.includeRelatedTasks === false
    )
      fail('INVALID_ALL_PAGES');
    let first, cursor;
    const seen = new Set(),
      ids = new Set();
    for (let page = 0; page < 100; page++) {
      const args = {
        ...payload,
        ...(cursor ? { [operation === 'requirement' ? 'taskCursor' : 'cursor']: cursor } : {}),
      };
      // A selected PRD is read once; subsequent requests only load the next task page.
      if (cursor && operation === 'requirement') {
        delete args.resourceId;
        delete args.contentRevision;
      }
      const result = (await this.call(operation, args)).data;
      const list = operation === 'requirement' ? result?.tasks : result;
      if (!object(list) || !Array.isArray(list.items) || !object(list.pageInfo))
        fail('INVALID_PAGINATION');
      if (
        first &&
        operation === 'requirement' &&
        first.requirement.version !== result.requirement.version
      )
        fail('SOURCE_CHANGED');
      for (const item of list.items) {
        if (typeof item.id !== 'string' || ids.has(item.id)) fail('PAGINATION_CHANGED');
        ids.add(item.id);
      }
      if (ids.size > 1000) fail('TOO_MANY_ITEMS');
      if (!first) first = result;
      else (operation === 'requirement' ? first.tasks : first).items.push(...list.items);
      const combined = operation === 'requirement' ? first.tasks : first;
      combined.pageInfo = list.pageInfo;
      combined.total = list.total;
      if (Buffer.byteLength(encode(first)) > 8 * 1024 * 1024) fail('RESULT_TOO_LARGE');
      if (list.pageInfo.hasMore === false) {
        if (!Number.isInteger(list.total) || list.total !== ids.size) fail('PAGINATION_CHANGED');
        return { data: first, allPagesRead: true };
      }
      if (list.pageInfo.hasMore !== true) fail('INVALID_PAGINATION');
      cursor = list.pageInfo.nextCursor;
      if (typeof cursor !== 'string' || !cursor || seen.has(cursor)) fail('INVALID_PAGINATION');
      seen.add(cursor);
    }
    fail('TOO_MANY_PAGES');
  }
}
async function hiddenPat() {
  if (!process.stdin.isTTY || !process.stderr.isTTY || !process.stdin.setRawMode)
    fail('INTERACTIVE_TERMINAL_REQUIRED');
  const input = process.stdin;
  const wasRaw = input.isRaw;
  input.setEncoding('utf8');
  input.setRawMode(true);
  input.resume();
  try {
    return await new Promise((resolvePat, reject) => {
      let value = '';
      const cleanup = () => input.off('data', onData);
      const onData = (text) => {
        for (const char of text) {
          if (char === '\u0003' || char === '\u0004') {
            cleanup();
            reject(new Error('LOGIN_CANCELLED'));
            return;
          }
          if (char === '\r' || char === '\n') {
            cleanup();
            resolvePat(value);
            return;
          }
          if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
          else value += char;
          if (value.length > 128) {
            cleanup();
            reject(new Error('INVALID_PAT'));
            return;
          }
        }
      };
      input.on('data', onData);
      process.stderr.write('Personal access token (hidden): ');
    });
  } finally {
    input.setRawMode(wasRaw);
    input.pause();
    process.stderr.write('\n');
  }
}
const help = {
  usage: 'node <skill>/scripts/aiflow.mjs <command> [--file input.json] [--all] [--approve sha256]',
  commands: [
    'task-plan --file input.json; save-task-plan --file input.json --approve hash',
    'login --url https://your-platform',
    'logout',
    ...Object.keys(routes),
    'resource-upload --file input.json --approve sha256',
    'preview <import|requirement-create|resource|resource-upload|save-task-plan|state|complete|defect-state|defect-fix> --file input.json',
    'resume --request local-request.json --approve sha256',
  ],
  credentials:
    'User-private ~/.config/aiflow-specflow; SPECFLOW_HOME may select another private directory. PAT is interactive only.',
  input:
    'Nonsecret request JSON via --file, default {}. No generic URL or API-path execution. --all reads up to 1000 items.',
};
export async function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help') return help;
  const flags = {};
  let action;
  for (let i = 0; i < rest.length; i++) {
    const value = rest[i];
    if (command === 'preview' && i === 0 && !value.startsWith('--')) {
      action = value;
      continue;
    }
    if (
      !['--url', '--file', '--all', '--approve', '--request'].includes(value) ||
      Object.hasOwn(flags, value)
    )
      fail('INVALID_ARGUMENTS');
    if (value === '--all') flags[value] = true;
    else {
      const next = rest[++i];
      if (!next || next.startsWith('--')) fail('INVALID_ARGUMENTS');
      flags[value] = next;
    }
  }
  const allowed =
    command === 'login'
      ? ['--url']
      : command === 'logout'
        ? []
        : command === 'preview'
          ? ['--file']
          : command === 'resume'
            ? ['--request', '--approve']
            : command === 'resource-upload'
              ? ['--file', '--approve']
              : ['--file', '--all', '--approve'];
  if (Object.keys(flags).some((key) => !allowed.includes(key))) fail('INVALID_ARGUMENTS');
  const client = new Client();
  if (command === 'login') {
    const url = platformOrigin(flags['--url']);
    return client.login(url, await hiddenPat());
  }
  if (command === 'logout') return client.logout();
  if (command === 'resume') {
    if (!flags['--request']) fail('REQUEST_PATH_REQUIRED');
    return client.resume(flags['--request'], flags['--approve']);
  }
  let payload = {};
  if (flags['--file']) {
    const raw = await readFile(flags['--file']);
    if (raw.length > ((action ?? command) === 'requirement-create' ? 512 : 100) * 1024)
      fail('INPUT_TOO_LARGE');
    try {
      payload = JSON.parse(raw.toString('utf8'));
    } catch {
      fail('INVALID_JSON_INPUT');
    }
  }
  if (!object(payload)) fail('INVALID_JSON_INPUT');
  if (command === 'preview') return preview(action, payload);
  if (command === 'resource-upload') return client.uploadResource(payload, flags['--approve']);
  if (flags['--all']) {
    if (flags['--approve']) fail('INVALID_ARGUMENTS');
    return client.all(command, payload);
  }
  return client.call(command, payload, flags['--approve']);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main()
    .then((result) => process.stdout.write(encode({ success: true, ...result }) + '\n'))
    .catch((error) => {
      // Never print raw errors, network causes, headers or credential values.
      const known =
        typeof error.message === 'string' && /^[A-Z_]+$/.test(error.message)
          ? error.message
          : 'CLIENT_ERROR';
      process.stderr.write(
        encode({
          success: false,
          error: known,
          status: error.status,
          code: error.code,
          requestId: error.requestId,
          request: error.request,
        }) + '\n',
      );
      process.exitCode = 1;
    });
}
