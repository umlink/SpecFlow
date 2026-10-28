// Review evidence only. Product services are imported from a fresh server build.
// Database mode executes SELECTs over synthetic CTEs, without inserting fixtures.
import { createRequire } from 'node:module';
import { readFile, writeFile, stat } from 'node:fs/promises';
import { loadEnvFile } from 'node:process';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const root = new URL('../../', import.meta.url);
const require = createRequire(new URL('server/package.json', root));
require('reflect-metadata');
const { Prisma, PrismaClient } = require('@prisma/client');
const moduleAt = (path) => import(new URL('server/dist/' + path, root));
const { AccessService } = await moduleAt('modules/access/access.service.js');
const { TasksService } = await moduleAt('modules/tasks/tasks.service.js');
const { ProjectsService } = await moduleAt('modules/projects/projects.service.js');
const { AttachmentsService } = await moduleAt('modules/attachments/attachments.service.js');
const { CommentsService } = await moduleAt('modules/comments/comments.service.js');
const { ProblemFilter } = await moduleAt('common/filters/problem.filter.js');
const { reportProgress } = await moduleAt('modules/reports/report-facts.js');
const { newId } = await moduleAt('common/utils/id.js');

const sourcePaths = [
  'server/src/modules/access/access.service.ts',
  'server/src/modules/tasks/tasks.service.ts',
  'server/src/modules/projects/projects.service.ts',
  'server/src/modules/attachments/attachments.service.ts',
  'server/src/modules/attachments/attachment-document.ts',
  'server/src/modules/reports/report-facts.ts',
  'server/src/modules/work-items/work-item-commands.service.ts',
  'server/src/modules/work-items/dto/work-item-commands.dto.ts',
  'server/src/modules/comments/comments.service.ts',
  'server/src/common/filters/problem.filter.ts',
  'server/src/common/utils/idempotency.ts',
  'server/src/infrastructure/database/prisma.service.ts',
  'server/src/modules/exports/exports.controller.ts',
  'server/src/bootstrap/openapi.ts',
  'server/src/modules/identity/auth.service.ts',
  'server/src/modules/ai/ai.service.ts',
  'server/src/modules/jobs/job-handler.ts',
  'server/openapi.json',
  'web/openapi.json',
  'web/src/lib/api/schema.d.ts',
];
const fingerprints = async () =>
  Object.fromEntries(
    await Promise.all(
      sourcePaths.map(async (path) => [
        path,
        createHash('sha256')
          .update(await readFile(new URL(path, root)))
          .digest('hex'),
      ]),
    ),
  );
const sourceBefore = await fingerprints();
const buildFreshness = await Promise.all(
  sourcePaths
    .filter((path) => path.startsWith('server/src/') && path.endsWith('.ts'))
    .map(async (path) => {
      const output = path.replace('server/src/', 'server/dist/').replace(/\.ts$/, '.js');
      const [source, built] = await Promise.all([
        stat(new URL(path, root)),
        stat(new URL(output, root)),
      ]);
      return { source: path, builtAtLeastAsRecentlyAsSource: built.mtimeMs >= source.mtimeMs };
    }),
);
if (buildFreshness.some((item) => !item.builtAtLeastAsRecentlyAsSource))
  throw new Error('Rebuild server before running the review recheck');
const actor = {
  userId: newId(),
  tenantId: newId(),
  sessionId: newId(),
  tokenVersion: 1,
  platformRole: 'none',
};
const projectId = newId();
const now = new Date();
const scope = {
  tenant: {
    id: actor.tenantId,
    name: 'Review',
    status: 'active',
    ownerUserId: actor.userId,
    version: 0,
  },
  member: { id: newId(), userId: actor.userId, role: 'owner', status: 'active' },
  project: {
    id: projectId,
    tenantId: actor.tenantId,
    leaderId: actor.userId,
    name: 'Review',
    status: 'active',
    version: 0,
  },
  projectMember: { id: newId(), userId: actor.userId, role: 'leader', status: 'active' },
};
const sqlOf = (args) =>
  args[0]?.sql === undefined ? Prisma.sql(args[0], ...args.slice(1)) : args[0];
const ok = async () => ({ count: 1 });

function transactionFixture({
  requirementCount = 0,
  taskCount = 0,
  temporaryCount = 0,
  refs = [],
  activeAttachment = false,
} = {}) {
  const state = {
    queries: [],
    updates: [],
    projectAccessCalls: 0,
    transactions: 0,
    exclusiveProject: false,
  };
  let keyRow;
  const tx = {
    async $executeRaw(...args) {
      const query = sqlOf(args);
      if (query.sql.includes('INSERT INTO idempotency_keys'))
        keyRow = {
          id: query.values[0],
          request_hash: query.values[5],
          status: 'processing',
          response_json: null,
          expires_at: new Date(Date.now() + 86400000),
        };
      return 1;
    },
    async $queryRaw(...args) {
      const query = sqlOf(args),
        text = query.sql.replace(/\s+/g, ' ').trim();
      state.queries.push(text);
      if (text.includes('FROM users WHERE'))
        return [{ id: actor.userId, status: 'active', tokenVersion: 1, platformRole: 'none' }];
      if (text.includes('FROM refresh_tokens')) return [{ id: newId() }];
      if (text.includes('FROM tenants WHERE')) return [scope.tenant];
      if (text.includes('FROM tenant_members WHERE')) return [scope.member];
      if (text.includes('FROM projects WHERE')) return [scope.project];
      if (text.includes('FROM project_members WHERE')) return [scope.projectMember];
      if (text.includes('FROM idempotency_keys')) return [keyRow];
      if (/^SELECT id FROM (requirements|tasks|attachments) WHERE/.test(text)) return [];
      if (text.startsWith('SELECT version')) return [{ version: 0 }];
      if (text.includes('SELECT r.id FROM attachment_references')) return [{ id: newId() }];
      if (text.includes('FROM attachment_references')) return refs;
      if (text.includes('FROM attachments WHERE'))
        return [
          {
            id: query.values[0],
            tenantId: actor.tenantId,
            projectId,
            uploaderId: actor.userId,
            storageKey: 'review-only',
            originalName: 'review.png',
            mimeType: 'image/png',
            sizeBytes: 1n,
            sha256: null,
            status: activeAttachment ? 'active' : 'temp',
            uploadCompletedAt: now,
            expiresAt: activeAttachment ? null : new Date(Date.now() + 86400000),
            activatedAt: activeAttachment ? new Date('2026-01-01T00:00:00Z') : null,
            deletedAt: null,
            cleanedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        ];
      throw new Error('Unhandled review fixture query');
    },
    tasks: {
      findMany: async () => Array.from({ length: taskCount }, () => ({ id: newId() })),
      count: async () => taskCount,
      updateMany: ok,
      create: async ({ data }) => ({
        ...data,
        assigneeIdRelation: null,
        createdByRelation: { id: actor.userId, displayName: 'Review' },
        hasCloseSnapshot: false,
        status: 'todo',
        version: 0,
        blockedReason: null,
        createdAt: now,
        updatedAt: now,
      }),
    },
    requirements: {
      findMany: async () => Array.from({ length: requirementCount }, () => ({ id: newId() })),
      updateMany: ok,
    },
    projectMembers: { findUnique: async () => ({ id: newId(), status: 'active' }), update: ok },
    projectMemberPeriods: { updateMany: ok },
    attachments: {
      findMany: async () => Array.from({ length: temporaryCount }, () => ({ id: newId() })),
      updateMany: ok,
      update: async (input) => {
        state.updates.push(input);
        return input.data;
      },
    },
    aiRequests: { updateMany: ok },
    tenantSettings: { findUniqueOrThrow: async () => ({ timezone: 'Asia/Shanghai' }) },
    taskStatusHistory: { create: ok },
    auditLogs: { create: ok },
    idempotencyKeys: { update: ok },
    attachmentReferences: { create: ok, delete: ok },
  };
  const db = {
    async $transaction(action, options) {
      state.transactions++;
      state.transactionOptions = options ?? null;
      return action(tx);
    },
  };
  const access = new AccessService(db);
  const projectAccess = access.project.bind(access);
  access.project = async (...args) => {
    state.projectAccessCalls++;
    state.exclusiveProject ||= Boolean(args[3]?.exclusiveProject);
    return projectAccess(...args);
  };
  const attachments = new AttachmentsService(db, access, {}, {});
  const tasks = new TasksService(db, access, attachments, { emit: ok });
  return { state, tx, db, access, attachments, tasks };
}

const evidence = {
  checkedAt: new Date().toISOString(),
  head: execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: fileURLToPath(root),
    encoding: 'utf8',
  }).trim(),
  node: process.version,
  buildFreshness,
  boundary:
    'Service-call instrumentation uses controlled Prisma fixtures; SQL-only mode uses synthetic MySQL CTEs. No business persistence, cloud calls or load test.',
  checks: {},
};

const removalCases = [];
for (const n of [1, 20]) {
  const f = transactionFixture({ requirementCount: n, taskCount: n, temporaryCount: n });
  await new ProjectsService(f.db, f.access).remove(
    actor,
    actor.tenantId,
    projectId,
    newId(),
    true,
    newId(),
  );
  removalCases.push({
    eachObjectCount: n,
    perObjectLockQueries: f.state.queries.filter((q) =>
      /^SELECT id FROM (requirements|tasks|attachments) WHERE/.test(q),
    ).length,
    exclusiveProject: f.state.exclusiveProject,
    transactionOptions: f.state.transactionOptions,
  });
}
evidence.checks.R01 = {
  status: removalCases.every(
    (c) => c.perObjectLockQueries === c.eachObjectCount * 3 && c.exclusiveProject,
  )
    ? 'confirmed_structure_only'
    : 'not_reproduced',
  cases: removalCases,
  limitation: 'No production timeout or percentile attribution was tested.',
};

const creationCases = [];
for (const withAttachment of [false, true]) {
  const f = transactionFixture();
  await f.tasks.create(
    actor,
    actor.tenantId,
    projectId,
    { title: 'Review', priority: 'P2', attachments: { mountIds: withAttachment ? [newId()] : [] } },
    newId(),
  );
  creationCases.push({
    withAttachment,
    projectAccessCalls: f.state.projectAccessCalls,
    scopeSqlQueries: f.state.queries.filter((q) =>
      /FROM (users|refresh_tokens|tenants|tenant_members|projects|project_members) WHERE/.test(q),
    ).length,
  });
}
evidence.checks.R03 = {
  status: creationCases.some((c) => c.projectAccessCalls > 1)
    ? 'confirmed_with_correction'
    : 'not_reproduced',
  cases: creationCases,
};

const refs = Array.from({ length: 100 }, () => ({
  id: newId(),
  attachmentId: newId(),
  referenceType: 'mount',
}));
const attachments = transactionFixture({ refs, activeAttachment: true });
await attachments.attachments.syncReferences(
  attachments.tx,
  actor,
  { tenantId: actor.tenantId, projectId, documentType: 'task', documentId: newId() },
  { mountIds: refs.map((r) => r.attachmentId), markdown: 'Unchanged references' },
);
evidence.checks.R04 = {
  status: attachments.state.updates.length === refs.length ? 'confirmed' : 'not_reproduced',
  unchangedActiveAttachments: refs.length,
  attachmentLockQueries: attachments.state.queries.filter((q) =>
    q.includes('FROM attachments WHERE'),
  ).length,
  liveReferenceQueries: attachments.state.queries.filter((q) =>
    q.includes('SELECT r.id FROM attachment_references'),
  ).length,
  attachmentUpdates: attachments.state.updates.length,
  activationTimestampsReassigned: attachments.state.updates.filter(
    (u) => u.data.activatedAt instanceof Date,
  ).length,
};

const read = transactionFixture();
await read.tasks.list(actor, actor.tenantId, projectId, { limit: 20 });
evidence.checks.R05 = {
  status: read.state.queries.some((q) => q.endsWith('FOR SHARE'))
    ? 'confirmed_lock_generation'
    : 'not_reproduced',
  pureRead: 'TasksService.list',
  scopeQueries: read.state.queries.length,
  shareLockQueries: read.state.queries.filter((q) => q.endsWith('FOR SHARE')).length,
  limitation: 'No real concurrent writer was blocked in this instrumentation.',
};

const retryCases = [];
for (const [code, nativeCode] of [
  ['P2034', null],
  ['P2010', '1213'],
  ['P2010', '1205'],
]) {
  const error = new Prisma.PrismaClientKnownRequestError('Synthetic review conflict', {
    code,
    clientVersion: Prisma.prismaVersion.client,
    ...(nativeCode ? { meta: { code: nativeCode } } : {}),
  });
  let projectAttempts = 0,
    commentAttempts = 0,
    httpStatus,
    projectRecovered = false;
  const projectDb = {
    async $transaction() {
      projectAttempts++;
      if (projectAttempts === 1) throw error;
      return { recovered: true };
    },
  };
  try {
    await new ProjectsService(projectDb, {}).create(actor, actor.tenantId, {}, newId());
    projectRecovered = true;
  } catch (caught) {
    const reply = {
      code(value) {
        httpStatus = value;
        return this;
      },
      type() {
        return this;
      },
      send() {},
      hasHeader() {
        return false;
      },
      header() {
        return this;
      },
    };
    new ProblemFilter({ error() {} }).catch(caught, {
      switchToHttp: () => ({
        getRequest: () => ({ url: '/review', id: 'review' }),
        getResponse: () => reply,
      }),
    });
  }
  const commentDb = {
    async $transaction(action) {
      commentAttempts++;
      if (commentAttempts === 1) throw error;
      return action({});
    },
  };
  // TS private method is called solely to observe the current retry implementation.
  await new CommentsService(commentDb, {}, {}, {}).transaction(async () => 'ok');
  retryCases.push({
    code,
    nativeCode,
    projectAttempts,
    commentAttempts,
    projectRecovered,
    commentRecovered: true,
    httpStatus,
  });
}
evidence.checks.R06 = {
  status: retryCases.every(
    (c) =>
      !c.projectRecovered &&
      c.commentRecovered &&
      c.projectAttempts === 1 &&
      c.commentAttempts === 2,
  )
    ? 'confirmed_fault_injection'
    : 'not_reproduced',
  cases: retryCases,
  limitation: 'Injected engine errors, not a naturally occurring MySQL deadlock.',
};

evidence.checks.R02 = { status: 'not_run', reason: 'Pass --mysql for read-only SQL evaluation.' };
if (process.argv.includes('--mysql')) {
  loadEnvFile(fileURLToPath(new URL('server/.env.test', root)));
  let url;
  try {
    url = new URL(process.env.TEST_DATABASE_URL ?? 'invalid:');
  } catch {
    throw new Error('Dedicated test database URL is invalid');
  }
  if (url.protocol !== 'mysql:' || !/^\/krflow_test(?:_[a-z0-9]+)?$/.test(url.pathname))
    throw new Error('Dedicated test database required');
  const db = new PrismaClient({ datasourceUrl: url.href });
  try {
    const cases = [];
    for (const target of ['draft', 'confirmed', 'in_progress']) {
      const tx = {
        async $queryRaw(...args) {
          const query = sqlOf(args);
          if (!query.sql.startsWith('WITH events AS')) throw new Error('Unexpected report SQL');
          const prefix = `WITH review_requirements AS (SELECT 'requirement' AS id,'tenant' AS tenant_id,'project' AS project_id,'Review' AS title,'P2' AS priority,TIMESTAMP('2026-01-01') AS created_at), review_history AS (SELECT 'requirement' AS requirement_id,'tenant' AS tenant_id,'event' AS id,'done' AS from_status,? AS to_status,TIMESTAMP('2026-10-20 12:00:00') AS created_at), events AS`;
          const sql = query.sql
            .replace(/\brequirement_status_history\b/g, 'review_history')
            .replace(/\brequirements\b/g, 'review_requirements')
            .replace('WITH events AS', prefix);
          return db.$queryRawUnsafe(sql, target, ...query.values);
        },
      };
      const result = await reportProgress(tx, 'tenant', 'project', 'requirement', {
        start: new Date('2026-10-01T00:00:00Z'),
        endExclusive: new Date('2026-11-01T00:00:00Z'),
        statsAsOf: new Date('2026-10-28T00:00:00Z'),
      });
      cases.push({
        from: 'done',
        target,
        expectedReopenedCount: 1,
        observedReopenedCount: result.reopenedCount,
        itemCount: result.items.length,
      });
    }
    const [version] = await db.$queryRaw`SELECT VERSION() AS version`;
    evidence.checks.R02 = {
      status: cases.some((c) => c.expectedReopenedCount !== c.observedReopenedCount)
        ? 'confirmed_mysql_select'
        : 'not_reproduced',
      databaseVersion: version.version,
      method:
        'Actual reportProgress SQL with the two domain tables replaced by synthetic CTEs. No business rows read or written.',
      cases,
    };
  } finally {
    await db.$disconnect();
  }
}

if (process.argv.includes('--openapi')) {
  const { NestFactory } = require('@nestjs/core');
  const { FastifyAdapter } = require('@nestjs/platform-fastify');
  const { ConfigService } = require('@nestjs/config');
  const { AppModule } = await moduleAt('app.module.js');
  const { createOpenApiDocument } = await moduleAt('bootstrap/openapi.js');
  const app = await NestFactory.create(AppModule, new FastifyAdapter(), { logger: false });
  try {
    app.get(ConfigService).set('NODE_ENV', 'test');
    app.setGlobalPrefix('api');
    // No app.init/listen: no scheduler or OnModuleInit cloud/database work.
    const live = createOpenApiDocument(app);
    const methods = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);
    const operations = (doc) =>
      Object.entries(doc.paths).flatMap(([path, item]) =>
        Object.keys(item)
          .filter((method) => methods.has(method))
          .map((method) => method.toUpperCase() + ' ' + path),
      );
    const server = JSON.parse(await readFile(new URL('server/openapi.json', root), 'utf8'));
    const web = JSON.parse(await readFile(new URL('web/openapi.json', root), 'utf8'));
    const serverOps = operations(server),
      webOps = operations(web),
      liveOps = operations(live);
    evidence.contractRecheck = {
      liveOperations: liveOps.length,
      serverSnapshotOperations: serverOps.length,
      webSnapshotOperations: webOps.length,
      missingFromWeb: serverOps.filter((op) => !webOps.includes(op)),
      extraInWeb: webOps.filter((op) => !serverOps.includes(op)),
      serverWebSemanticEqual: isDeepStrictEqual(server, web),
    };
    evidence.csvRecheck = ['tasks', 'requirements', 'time-entries'].map((kind) => {
      const op =
        live.paths['/api/tenants/{tenantId}/projects/{projectId}/exports/' + kind + '.csv'].get;
      return {
        kind,
        successMedia: Object.keys(op.responses['200'].content ?? {}),
        forbiddenMedia: Object.keys(op.responses['403'].content ?? {}),
        retryAfterDeclared: Boolean(op.responses['429'].headers?.['Retry-After']),
      };
    });
  } finally {
    await app.close();
  }
}

evidence.stableSourceSnapshot =
  JSON.stringify(sourceBefore) === JSON.stringify(await fingerprints());
evidence.sourceSha256 = sourceBefore;
if (!evidence.stableSourceSnapshot)
  throw new Error('Source changed during recheck; rerun after rebuilding');
if (process.argv.includes('--write'))
  await writeFile(
    new URL('backend-review-recheck.json', import.meta.url),
    JSON.stringify(evidence, null, 2) + '\n',
  );
process.stdout.write(JSON.stringify(evidence, null, 2) + '\n');
