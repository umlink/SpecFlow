import { Prisma, PrismaClient } from '@prisma/client';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { Session } from 'node:inspector';
const value = process.env.TEST_DATABASE_URL;
if (
  !value ||
  new URL(value).protocol !== 'mysql:' ||
  !/^\/krflow_test(?:_[a-z0-9]+)?$/.test(new URL(value).pathname)
)
  throw new Error('Dedicated test database required');
const db = new PrismaClient({ datasourceUrl: value, log: [{ level: 'query', emit: 'event' }] });
const evidence = new URL('../../.project-flow/evidence/', import.meta.url);
const baseline = JSON.parse(await readFile(new URL('performance-baseline.json', evidence), 'utf8'));
const inspector = new Session();
inspector.connect();
const profileCall = (method) =>
  new Promise((resolve, reject) =>
    inspector.post(method, (err, result) => (err ? reject(err) : resolve(result))),
  );
let events = [];
db.$on('query', (e) =>
  events.push({
    kind: e.query.includes('JSON_ARRAYAGG')
      ? 'json-summary'
      : e.query.includes('WITH bounds')
        ? 'burn-window'
        : 'other',
    durationMs: e.duration,
  }),
);
try {
  const tenant = await db.tenants.findUniqueOrThrow({ where: { id: baseline.tenantId } });
  if (tenant.name !== 'PERFORMANCE ' + tenant.id) throw new Error('Synthetic marker missing');
  const iteration = await db.iterations.findFirstOrThrow({
    where: { tenantId: tenant.id, name: 'Dense baseline iteration' },
  });
  const { iterationContext, iterationBurndown } =
    await import('../dist/modules/iterations/iteration-queries.js');
  if (process.argv[2] !== 'burn') {
    const queries = [];
    const wrapped = {
      tenantSettings: db.tenantSettings,
      $queryRaw: async (...args) => {
        const started = performance.now();
        let result;
        try {
          result = await db.$queryRaw(...args);
          queries.push({
            kind: args[0]?.[0]?.includes('JSON_ARRAYAGG')
              ? 'json-summary'
              : args[0]?.[0]?.includes('estimate_hours AS estimate')
                ? 'task-metadata'
                : args[0]?.[0]?.includes('h.task_id AS id')
                  ? 'task-hours'
                  : 'other',
            wallMs: performance.now() - started,
            rows: Array.isArray(result) ? result.length : null,
            jsonBytes: Buffer.byteLength(
              JSON.stringify(result, (_key, value) =>
                typeof value === 'bigint' ? value.toString() : value,
              ),
            ),
          });
          return result;
        } catch (error) {
          queries.push({
            kind: args[0]?.[0]?.includes('JSON_ARRAYAGG')
              ? 'json-summary'
              : args[0]?.[0]?.includes('estimate_hours AS estimate')
                ? 'task-metadata'
                : args[0]?.[0]?.includes('h.task_id AS id')
                  ? 'task-hours'
                  : 'other',
            wallMs: performance.now() - started,
            errorCode: error.code,
            nativeCode: error.meta?.code,
          });
          throw error;
        }
      },
    };
    await profileCall('Profiler.enable');
    await profileCall('Profiler.start');
    const attempts = [];
    for (let i = 0; i < 2; i++) {
      events = [];
      const begin = performance.now();
      const prior = queries.length;
      try {
        const result = await iterationContext(
          wrapped,
          tenant.id,
          iteration.projectId,
          iteration,
          new Date(),
        );
        attempts.push({
          wallMs: performance.now() - begin,
          summaryHash: result.summaryHash,
          queries: queries.slice(prior),
          events: [...events],
        });
      } catch (error) {
        attempts.push({
          wallMs: performance.now() - begin,
          errorCode: error.code,
          nativeCode: error.meta?.code,
          queries: queries.slice(prior),
          events: [...events],
        });
      }
    }
    const { profile } = await profileCall('Profiler.stop');
    const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
    const totals = new Map();
    for (let i = 0; i < (profile.samples?.length ?? 0); i++) {
      const node = nodes.get(profile.samples[i]);
      if (!node) continue;
      const f = node.callFrame;
      const key = JSON.stringify({ function: f.functionName, url: f.url, line: f.lineNumber });
      totals.set(key, (totals.get(key) ?? 0) + (profile.timeDeltas?.[i] ?? 0));
    }
    const cpu = [...totals]
      .map(([key, us]) => ({ ...JSON.parse(key), milliseconds: us / 1000 }))
      .sort((a, b) => b.milliseconds - a.milliseconds)
      .slice(0, 70);
    const output = {
      at: new Date().toISOString(),
      scope:
        'Standalone application-identical context SQL with MAX_EXECUTION_TIME(2000), outside interactive transaction; read-only; not a production budget change',
      compiledSha256: createHash('sha256')
        .update(
          await readFile(
            new URL('../dist/modules/iterations/iteration-queries.js', import.meta.url),
          ),
        )
        .digest('hex'),
      attempts,
      cpu,
    };
    await writeFile(
      new URL('performance-preview-standalone.json', evidence),
      JSON.stringify(output, null, 2) + '\n',
    );
    console.log(JSON.stringify({ attempts }));
  }
  const settings = await db.tenantSettings.findUniqueOrThrow({ where: { tenantId: tenant.id } });
  // Capture the exact application query for a bounded read-only EXPLAIN ANALYZE diagnostic.
  let burnQueries = [];
  const burnTx = {
    tenantSettings: db.tenantSettings,
    $queryRaw: async (...args) => {
      burnQueries.push(args);
      return db.$queryRaw(...args);
    },
  };
  try {
    await iterationBurndown(
      burnTx,
      tenant.id,
      iteration.projectId,
      iteration,
      new Date(),
      settings.timezone,
    );
  } catch {
    /* Expected application 2s timeout is retained above; ANALYZE below is diagnostic only. */
  }
  const analyze = [];
  for (const args of burnQueries) {
    const strings = args[0];
    if (!Array.isArray(strings)) continue;
    const query = Prisma.sql(strings, ...args.slice(1));
    const values = query.values;
    const text = query.sql.replace(
      /MAX_EXECUTION_TIME\((?:2000|3000)\)/u,
      'MAX_EXECUTION_TIME(5000)',
    );
    const begin = performance.now();
    try {
      const rows = await db.$queryRawUnsafe('EXPLAIN ANALYZE ' + text, ...values);
      analyze.push({ wallMs: performance.now() - begin, plan: rows });
    } catch (error) {
      analyze.push({
        wallMs: performance.now() - begin,
        errorCode: error.code,
        nativeCode: error.meta?.code,
      });
    }
  }
  await writeFile(
    new URL('performance-packed-burndown-analyze.json', evidence),
    JSON.stringify(
      {
        at: new Date().toISOString(),
        scope:
          'Read-only EXPLAIN ANALYZE 5s diagnostic, production remains 2s; shared development database',
        analyze,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(
    JSON.stringify({
      analyze: analyze.map(({ wallMs, errorCode, nativeCode }) => ({
        wallMs,
        errorCode,
        nativeCode,
      })),
    }),
  );
} finally {
  inspector.disconnect();
  await db.$disconnect();
}
