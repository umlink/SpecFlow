import { archiveExtension } from '../attachments/prototype-format.js';
import { AttachmentsService } from '../attachments/attachments.service.js';
import { prototypePath } from '../attachments/prototype-bundle.js';
import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import type { Actor } from '../identity/actor.js';
import { RequirementChangesService } from '../requirements/requirement-changes.service.js';
import { RequirementResourcesService } from '../requirements/requirement-resources.service.js';

export const sourceTarget = z.strictObject({
  projectId: z.uuid(),
  requirementId: z.uuid(),
  snapshotId: z.uuid().optional(),
});
export const historyInput = sourceTarget.omit({ snapshotId: true }).extend({
  fromRevision: z.number().int().nonnegative(),
  toRevision: z.number().int().nonnegative().optional(),
  afterRevision: z.number().int().nonnegative().optional(),
  limit: z.number().int().min(1).max(100).default(100),
});
export const resourceInput = sourceTarget.extend({
  resourceId: z.uuid(),
  contentRevision: z.number().int().positive(),
  category: z.enum(['prd', 'prototype']),
  entryPath: prototypePath.optional(),
});
export const resourceTextResponse = z.strictObject({
  resourceId: z.uuid(),
  contentRevision: z.number().int().positive(),
  sha256: z.string(),
  format: z.enum(['markdown', 'static_semantics']),
  text: z.string(),
});

@Injectable()
export class DeveloperSourcesService {
  constructor(
    private readonly changes: RequirementChangesService,
    private readonly resources: RequirementResourcesService,
    private readonly attachments: AttachmentsService,
  ) {}

  private scope(actor: Actor, input: z.infer<typeof sourceTarget>) {
    if (!actor.tenantId) throw new BusinessError(401, 'AUTH_REQUIRED');
    return {
      tenantId: actor.tenantId,
      projectId: input.projectId,
      requirementId: input.requirementId,
    };
  }

  snapshot(actor: Actor, input: z.infer<typeof sourceTarget>) {
    const scope = this.scope(actor, input);
    return runHeavyQuery(scope.tenantId, () =>
      this.changes.snapshot(actor, scope, input.snapshotId),
    );
  }

  history(actor: Actor, input: z.infer<typeof historyInput>) {
    const scope = this.scope(actor, input);
    return runHeavyQuery(scope.tenantId, () => this.changes.history(actor, scope, input));
  }

  content(
    actor: Actor,
    input: z.infer<typeof resourceInput>,
    signal: AbortSignal,
    includeText = false,
  ) {
    const scope = this.scope(actor, input);
    return runHeavyQuery(scope.tenantId, async () => {
      if (!input.snapshotId) {
        const result = await this.resources.readContent(
          actor,
          scope,
          input.resourceId,
          input.category,
          signal,
        );
        if (result.contentRevision !== input.contentRevision)
          throw new BusinessError(409, 'SOURCE_CHANGED');
        const content =
          includeText && archiveExtension(result.mimeType) && result.attachmentId
            ? await this.attachments.prototypeText(
                actor,
                scope.tenantId,
                scope.projectId,
                result.attachmentId,
                input.entryPath,
                signal,
              )
            : result.markdown;
        return { content, sha256: result.sha256, bytes: result.bytes, mimeType: result.mimeType };
      }
      const snapshot = await this.changes.snapshot(actor, scope, input.snapshotId);
      if (snapshot.legacy) throw new BusinessError(409, 'SOURCE_SNAPSHOT_UNAVAILABLE');
      const source = snapshot.sources.find((item) => item.resourceId === input.resourceId);
      if (!source) throw new BusinessError(404, 'NOT_FOUND');
      if (source.contentRevision !== input.contentRevision || source.kind !== input.category)
        throw new BusinessError(409, 'SOURCE_CHANGED');
      const result = await this.changes.resolveSnapshotSources(
        actor,
        scope,
        signal,
        input.snapshotId,
        { resourceId: input.resourceId, rawPrototype: true },
      );
      const document = result.documents.find((item) => item.id === input.resourceId);
      if (!document) throw new BusinessError(409, 'SOURCE_SNAPSHOT_UNAVAILABLE');
      return {
        content:
          includeText && archiveExtension(document.mimeType) && source.attachmentId
            ? await this.attachments.prototypeText(
                actor,
                scope.tenantId,
                scope.projectId,
                source.attachmentId,
                input.entryPath,
                signal,
              )
            : document.text,
        mimeType: document.mimeType,
        sha256: createHash('sha256').update(document.bytes).digest('hex'),
        bytes: document.bytes,
      };
    });
  }
}
