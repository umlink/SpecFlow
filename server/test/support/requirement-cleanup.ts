import type { Prisma } from '@prisma/client';

/** Remove only source history owned by requirements in this fixture's scope. */
export async function cleanupRequirementSources(
  tx: Prisma.TransactionClient,
  where: Prisma.RequirementsWhereInput,
) {
  const requirements = await tx.requirements.findMany({ where, select: { id: true } });
  const requirementIds = requirements.map((row) => row.id);
  if (!requirementIds.length) return;
  const scope = { requirementId: { in: requirementIds } };
  await tx.jobs.deleteMany({
    where: {
      type: 'requirement_change_notification',
      OR: requirementIds.map((id) => ({ dedupeKey: { startsWith: `requirement_change:${id}:` } })),
    },
  });
  const snapshots = await tx.requirementSourceSnapshots.findMany({
    where: scope,
    select: { id: true },
  });
  await tx.attachmentReferences.deleteMany({
    where: {
      documentType: 'requirement_source_snapshot',
      documentId: { in: snapshots.map((row) => row.id) },
    },
  });
  await tx.requirementChangeNotificationBuffers.deleteMany({ where: scope });
  await tx.requirementChangeReads.deleteMany({ where: scope });
  await tx.requirementContentChanges.deleteMany({ where: scope });
  await tx.requirements.updateMany({
    where,
    data: { currentSourceSnapshotId: null, lastTestGenerationSnapshotId: null },
  });
  await tx.requirementSourceSnapshots.updateMany({
    where: scope,
    data: { parentSourceSnapshotId: null },
  });
  await tx.requirementSourceSnapshots.deleteMany({ where: scope });
  await tx.requirementPreviewTickets.deleteMany({ where: scope });
  await tx.requirementResources.updateMany({ where: scope, data: { parentId: null } });
  await tx.requirementResources.deleteMany({ where: scope });
}
