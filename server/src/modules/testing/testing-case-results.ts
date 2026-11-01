import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { caseExecutionResult } from './dto/testing.dto.js';

/** Aliases r/q/s are local to the latest-result subquery. All items in a batch
 * and the selected PRD revisions must still match before it can count as current. */
const currentRun = Prisma.sql`(
  q.current_test_basis_id=r.basis_id AND s.id IS NOT NULL AND
  q.testing_source_revision=COALESCE(CAST(JSON_UNQUOTE(JSON_EXTRACT(s.snapshot_json,'$.testingSourceRevision')) AS SIGNED),-1)
  AND NOT EXISTS (
    SELECT 1 FROM test_run_items ri LEFT JOIN test_cases c
      ON c.id=ri.case_id AND c.tenant_id=r.tenant_id AND c.project_id=r.project_id
    WHERE ri.run_id=r.id AND (c.id IS NULL OR c.version<>ri.case_version OR c.clarity_revision<>ri.clarity_revision OR c.state<>'active')
  ) AND NOT EXISTS (
    SELECT 1 FROM JSON_TABLE(s.snapshot_json,'$.sources[*]' COLUMNS(
      kind VARCHAR(16) PATH '$.kind',
      document_id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci PATH '$.documentId' NULL ON EMPTY,
      revision INT PATH '$.contentRevision' NULL ON EMPTY
    )) src LEFT JOIN requirement_resources rr
      ON rr.id=src.document_id AND rr.tenant_id=r.tenant_id AND rr.project_id=r.project_id AND rr.requirement_id=r.requirement_id
    WHERE src.kind='document' AND (rr.id IS NULL OR src.revision IS NULL OR rr.content_revision<>src.revision)
  )
)`;

function latestResult(channel: 'human' | 'ai') {
  return Prisma.sql`(
    SELECT JSON_OBJECT('runId',r.id,'status',i.status,'contextHash',r.context_hash,'current',IF(${currentRun},1,0))
    FROM test_run_items i JOIN test_runs r ON r.id=i.run_id AND r.tenant_id=tc.tenant_id AND r.project_id=tc.project_id
    JOIN requirements q ON q.id=r.requirement_id AND q.tenant_id=r.tenant_id AND q.project_id=r.project_id
    LEFT JOIN test_basis_snapshots s ON s.id=r.basis_id AND s.tenant_id=r.tenant_id AND s.project_id=r.project_id
    WHERE i.case_id=tc.id AND i.tenant_id=tc.tenant_id AND i.project_id=tc.project_id AND r.channel=${channel}
    ORDER BY r.created_at DESC,r.id DESC LIMIT 1
  )`;
}

/** Same projection feeds filtering/counting and the visible page; no page-local filtering. */
export function caseResultsQuery(where: Prisma.Sql, source = Prisma.sql`test_cases`) {
  return Prisma.sql`SELECT tc.id,tc.updated_at AS updatedAt,
    ${latestResult('human')} AS humanResult,${latestResult('ai')} AS aiResult,
    (SELECT COUNT(*) FROM test_case_clarifications cl WHERE cl.case_id=tc.id
      AND cl.tenant_id=tc.tenant_id AND cl.project_id=tc.project_id AND cl.state='open') AS openClarifications
    FROM ${source} tc WHERE ${where}`;
}

export function currentResultStatus(column: 'humanResult' | 'aiResult') {
  const field = column === 'humanResult' ? Prisma.sql`humanResult` : Prisma.sql`aiResult`;
  return Prisma.sql`CASE WHEN JSON_EXTRACT(${field},'$.current')=1
    THEN JSON_UNQUOTE(JSON_EXTRACT(${field},'$.status')) ELSE 'not_run' END`;
}

export const disagreementPredicate = Prisma.sql`(
  JSON_EXTRACT(humanResult,'$.current')=1 AND JSON_EXTRACT(aiResult,'$.current')=1
  AND JSON_UNQUOTE(JSON_EXTRACT(humanResult,'$.contextHash'))=JSON_UNQUOTE(JSON_EXTRACT(aiResult,'$.contextHash'))
  AND ((JSON_UNQUOTE(JSON_EXTRACT(humanResult,'$.status'))='passed' AND JSON_UNQUOTE(JSON_EXTRACT(aiResult,'$.status'))='failed')
    OR (JSON_UNQUOTE(JSON_EXTRACT(humanResult,'$.status'))='failed' AND JSON_UNQUOTE(JSON_EXTRACT(aiResult,'$.status'))='passed'))
)`;

const storedResult = caseExecutionResult
  .omit({ current: true })
  .extend({
    current: z.union([z.boolean(), z.literal(0), z.literal(1)]).transform(Boolean),
  })
  .nullable();
export const caseResultRow = z.object({
  id: z.string(),
  updatedAt: z.date(),
  humanResult: storedResult,
  aiResult: storedResult,
  openClarifications: z.coerce.number().int().nonnegative(),
});

export function caseResultView(row: z.infer<typeof caseResultRow>) {
  const { humanResult, aiResult, openClarifications } = row;
  return {
    humanResult,
    aiResult,
    openClarifications,
    resultDisagreement: Boolean(
      humanResult?.current &&
      aiResult?.current &&
      humanResult.contextHash === aiResult.contextHash &&
      ((humanResult.status === 'passed' && aiResult.status === 'failed') ||
        (humanResult.status === 'failed' && aiResult.status === 'passed')),
    ),
  };
}
