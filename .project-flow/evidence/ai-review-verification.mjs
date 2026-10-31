// Evidence only: build server first. Controlled service calls never touch real data.
// Run: node --env-file=server/.env .project-flow/evidence/ai-review-verification.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFile, stat, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = new URL("../../", import.meta.url);
const require = createRequire(new URL("server/package.json", root));
const { Prisma, PrismaClient } = require("@prisma/client");
const { ExportsService } =
  await import("../../server/dist/modules/exports/exports.service.js");
const { RequirementsService } =
  await import("../../server/dist/modules/requirements/requirements.service.js");
const { WorkbenchSearchService } =
  await import("../../server/dist/modules/insights/workbench-search.service.js");
const { timeExportQuery } =
  await import("../../server/dist/modules/exports/dto/exports.dto.js");
const { errorCodeNumber } =
  await import("../../server/dist/common/errors/error-code-numbers.js");
const { inlineAttachmentIds } =
  await import("../../server/dist/modules/attachments/markdown-references.js");
const { referenceInputSchema } =
  await import("../../server/dist/modules/attachments/dto/attachments.dto.js");

const tracked = [
  "server/src/modules/exports/exports.service.ts",
  "server/src/modules/requirements/requirements.service.ts",
  "server/src/modules/insights/workbench-search.service.ts",
  "server/src/modules/attachments/markdown-references.ts",
  "server/src/modules/attachments/dto/attachments.dto.ts",
  "server/src/common/utils/idempotency.ts",
  "server/src/common/errors/error-code-numbers.ts",
  "server/src/common/filters/problem.filter.ts",
  "server/prisma/schema.prisma",
  "web/src/lib/api/client.ts",
  "web/src/app/auth-lifecycle.tsx",
  "web/src/features/tasks/task-board-detail.tsx",
  "web/src/features/tasks/task-list-page.tsx",
  "web/src/features/ai/ai-features-panel.tsx",
  "web/src/features/requirements/requirement-detail-page.tsx",
];
const fingerprints = async () =>
  Object.fromEntries(
    await Promise.all(
      tracked.map(async (path) => [
        path,
        createHash("sha256")
          .update(await readFile(new URL(path, root)))
          .digest("hex"),
      ]),
    ),
  );
const before = await fingerprints();
for (const path of tracked.filter((p) => p.startsWith("server/src/"))) {
  const built = path
    .replace("server/src/", "server/dist/")
    .replace(/\.ts$/, ".js");
  assert(
    (await stat(new URL(built, root))).mtimeMs >=
      (await stat(new URL(path, root))).mtimeMs,
    `Build stale: ${path}`,
  );
}
const attachmentIds = Array.from(
  { length: 101 },
  (_, index) => `01900000-0000-7000-8000-${index.toString().padStart(12, "0")}`,
);
const markdown = (ids) =>
  ids.map((id) => `![x](aiflow-attachment:${id})`).join("\n");
assert.equal(
  inlineAttachmentIds(markdown(attachmentIds.slice(0, 100))).length,
  100,
);
assert.throws(
  () => inlineAttachmentIds(markdown(attachmentIds)),
  (error) => error.getResponse().code === "TOO_MANY_ATTACHMENTS",
);
assert(
  !referenceInputSchema.safeParse({ mountIds: attachmentIds, markdown: "" })
    .success,
);
const actor = {
  userId: "review-user",
  tenantId: "review-tenant",
  sessionId: "review-session",
  tokenVersion: 0,
  platformRole: "none",
};
const access = { project: async () => ({}), tenant: async () => ({}) };
let captured;
const exportDb = {
  $transaction: async (action) =>
    action({
      $queryRaw: async (strings, ...values) => {
        captured = Prisma.sql(strings, ...values);
        return [];
      },
    }),
};
const query = timeExportQuery.parse({
  startDate: "2026-10-01",
  endDate: "2026-10-31",
  nonTask: "true",
});
await new ExportsService(exportDb, access).batch(
  actor,
  "review-tenant",
  "review-project",
  { kind: "time-entries", query },
  null,
  new Date(),
);
assert.equal(query.nonTask, true);
assert(!/x\.task_id\s+IS\s+NULL/i.test(captured.sql));
const exportEvidence = {
  nonTaskAccepted: true,
  taskNullFilterApplied: false,
  sql: captured.sql,
  boundary:
    "Actual Service SQL capture with stub database; no real export executed",
};

let idempotencyTouched = false;
const requestDb = {
  $transaction: async (action) =>
    action({
      $queryRaw: async () => [{ status: "completed" }],
      $executeRaw: async () => {
        idempotencyTouched = true;
        return 1;
      },
    }),
};
let rejectedBeforeReplay = false;
try {
  await new RequirementsService(requestDb, access, {}, {}).create(
    actor,
    "review-tenant",
    "review-project",
    { title: "review", iterationId: "review-iteration" },
    "review-key",
  );
} catch (error) {
  rejectedBeforeReplay = error.getStatus?.() === 409;
}
assert(rejectedBeforeReplay && !idempotencyTouched);

let recent;
const workbenchDb = {
  $transaction: async (action) =>
    action({
      tenantSettings: {
        findUnique: async () => ({ timezone: "Asia/Shanghai" }),
      },
      $queryRaw: async (strings, ...values) => {
        const q = Prisma.sql(strings, ...values);
        if (q.sql.includes("UNION ALL")) recent = q;
        return [];
      },
    }),
};
await new WorkbenchSearchService(workbenchDb, access).workbench(
  actor,
  "review-tenant",
);
assert(recent && (recent.sql.match(/LIMIT/gi) ?? []).length === 1);

const db = new PrismaClient();
const plans = {};
let indexes;
try {
  indexes =
    await db.$queryRaw`SELECT TABLE_NAME AS tableName,INDEX_NAME AS indexName,GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS columnsInOrder FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('task_status_history','requirements','notifications','audit_logs') GROUP BY TABLE_NAME,INDEX_NAME`;
  const tid = "01900000-0000-7000-8000-000000000002";
  const pid = "01a18fa2-e8a6-719c-9e27-82be7118402e";
  const input = {
    history: [
      "SELECT id FROM task_status_history WHERE tenant_id=? AND project_id=? AND created_at<NOW()",
      [tid, pid],
    ],
    notification: [
      "SELECT id FROM notifications WHERE tenant_id=? AND project_id=? AND document_type='task' AND document_id='00000000-0000-7000-8000-000000000001'",
      [tid, pid],
    ],
    auditRetention: [
      "SELECT id FROM audit_logs WHERE created_at<DATE_SUB(NOW(),INTERVAL 180 DAY) ORDER BY created_at,id LIMIT 1000",
      [],
    ],
    auditPlatform: [
      "SELECT id FROM audit_logs WHERE tenant_id IS NULL ORDER BY created_at DESC,id DESC LIMIT 51",
      [],
    ],
  };
  for (const [name, [sql, values]] of Object.entries(input)) {
    // EXPLAIN only: does not execute writes, FOR UPDATE, or EXPLAIN ANALYZE.
    const raw = await db.$queryRawUnsafe("EXPLAIN " + sql, ...values);
    plans[name] = raw.map((row) => ({
      table: row.table ?? row.f2,
      type: row.type ?? row.f4,
      key: row.key ?? row.f6,
      estimatedRows: row.rows ?? row.f9,
      extra: row.Extra ?? row.f11,
    }));
  }
} finally {
  await db.$disconnect();
}
assert.deepEqual(before, await fingerprints());
const evidence = {
  checkedAt: new Date().toISOString(),
  baseCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: fileURLToPath(root),
    encoding: "utf8",
  }).trim(),
  workingTreeContainsPriorAiSettingsFix: true,
  sourceSha256: before,
  freshBuildChecked: true,
  controlled: {
    attachmentReferences: {
      maxMounts: 100,
      maxInline: 100,
      rejects101Mounts: true,
      rejects101Inline: true,
      maximumReferences: 200,
      listTake: 201,
    },
    exportNonTask: exportEvidence,
    requirementCreate: {
      completedTargetRejectedBeforeIdempotencyLookup:
        rejectedBeforeReplay && !idempotencyTouched,
      boundary:
        "Controlled service call; no successful create/replay persisted",
    },
    recent: {
      limitClauses: 1,
      sql: recent.sql,
      boundary:
        "Captured actual workbench SQL with stub database; no materialization timing measured",
    },
    errorCodes: {
      AI_INVALID_OUTPUT: errorCodeNumber("AI_INVALID_OUTPUT"),
      CONTEXT_TOO_LARGE: errorCodeNumber("CONTEXT_TOO_LARGE"),
      fallback: errorCodeNumber("HTTP_ERROR"),
    },
  },
  developmentDatabase: {
    readOnly: true,
    indexMetadata: indexes,
    explain: plans,
    estimatesAreNotMeasuredTimings: true,
    fullEndpointPlansChecked: false,
  },
  validation: {
    serverBuild:
      "passed using installed nest binary; pnpm wrapper attempted dependency reinstall and was stopped without changing dependencies",
    uiDiagnostics: {
      passed: 3,
      filteredSkipped: 22,
      scope:
        "Mock API: repeated requirement completion, ordinary 403 denied handler, unchanged failed AI model retry",
      log: "/tmp/krflow-review-ui-diagnostics.log",
      temporaryTestsRemoved: true,
    },
    browser: {
      passed: 1,
      scope:
        "Existing 1440px Mock board interaction case including close dirty confirmation",
      log: "/tmp/krflow-review-board-chrome.log",
      initialDefaultBrowserRun:
        "2 launch failures: missing Playwright bundled executable; used installed Chrome for targeted rerun",
    },
  },
  businessCodeChanged: false,
  productionCapacityVerified: false,
  realProviderCalls: 0,
  limits: [
    "47 numbered claims and two additional findings reviewed; most are source/spec verification, not runtime reproductions",
    "Database plans cover representative predicates, not full report/burndown SQL or concurrency load",
    "No security-wide assurance or full regression pass claimed",
  ],
};
await writeFile(
  new URL("ai-review-verification.json", import.meta.url),
  JSON.stringify(
    evidence,
    (_, value) => (typeof value === "bigint" ? value.toString() : value),
    2,
  ) + "\n",
);
console.log(
  JSON.stringify({
    controlledChecks: 5,
    explainPlans: Object.keys(plans).length,
    sourceFingerprints: tracked.length,
  }),
);
