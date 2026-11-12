import type { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';

export const testingStrategyVersion = 1;

/** Requirement fields whose change invalidates test content relevance. Assignee,
 * priority, status and iteration are deliberately excluded: they never move the
 * testing source revision. */
const CONTENT_FIELDS = ['title', 'descriptionMd', 'acceptanceCriteriaMd'] as const;

export type RequirementContent = Pick<
  { title: string; descriptionMd: string | null; acceptanceCriteriaMd: string | null },
  (typeof CONTENT_FIELDS)[number]
>;

export function requirementContentChanged(
  before: RequirementContent,
  after: RequirementContent,
): boolean {
  return CONTENT_FIELDS.some((field) => (before[field] ?? null) !== (after[field] ?? null));
}

/** Bump requirements.testing_source_revision exactly when relevant content changed.
 * Returns the new revision value; call inside the same transaction as the write. */
export async function bumpTestingSourceRevision(
  tx: Prisma.TransactionClient,
  requirementId: string,
  before: RequirementContent,
  after: RequirementContent,
): Promise<number | null> {
  if (!requirementContentChanged(before, after)) return null;
  await tx.$executeRaw`
    UPDATE requirements SET testing_source_revision = testing_source_revision + 1
    WHERE id = ${requirementId}`;
  await tx.testCases.updateMany({
    where: { requirementId },
    data: { executionStatus: 'pending', version: { increment: 1 } },
  });
  const [row] = await tx.$queryRaw<{ testing_source_revision: number }[]>`
    SELECT testing_source_revision FROM requirements WHERE id = ${requirementId}`;
  return row?.testing_source_revision ?? null;
}

/** Normalized basis hash input: only content that can move test expectations.
 * Newlines are unified and field order canonicalized; whitespace inside text is
 * preserved because it may be semantically meaningful. */
export function basisHashInput(content: RequirementContent, sources: unknown): string {
  const normalize = (value: string) => value.replace(/\r\n?/g, '\n');
  return JSON.stringify({
    strategyVersion: testingStrategyVersion,
    title: normalize(content.title),
    descriptionMd: content.descriptionMd === null ? null : normalize(content.descriptionMd),
    acceptanceCriteriaMd:
      content.acceptanceCriteriaMd === null ? null : normalize(content.acceptanceCriteriaMd),
    sources,
  });
}

export function basisHash(content: RequirementContent, sources: unknown): string {
  return createHash('sha256').update(basisHashInput(content, sources)).digest('hex');
}
