import { archiveExtension } from '../attachments/prototype-format.js';
import { RESOURCE_FILE_BYTES } from '../attachments/attachment-limits.js';
import { bundleInfo, prototypeBundleSchema } from '../attachments/prototype-bundle.js';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import type { RequirementResources } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { newId } from '../../common/utils/id.js';
import { writeAudit } from '../../common/utils/audit.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { ProjectContext } from '../access/access.service.js';
import { isProjectManager } from '../access/project-permissions.js';
import type { Actor } from '../identity/actor.js';
import { AttachmentsService } from '../attachments/attachments.service.js';
import * as dto from './dto/requirement-resources.dto.js';
import { normalizedResourceName, validateResourcePosition } from './resource-tree.js';
import { resourceHeadings } from './resource-headings.js';
import { RequirementChangesService } from './requirement-changes.service.js';

const dbCounter = z.union([z.number(), z.bigint()]).transform(Number);
const parentSchema = z.object({
  id: z.string(),
  version: dbCounter,
  resourceVersion: dbCounter,
  prdVersion: dbCounter,
  status: z.string(),
  businessModulesVersion: dbCounter,
});
type Sql = Prisma.TransactionClient;
type Scope = { tenantId: string; projectId: string; requirementId: string };
export type ResourceScope = Scope;

@Injectable()
export class RequirementResourcesService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly attachments: AttachmentsService,
    private readonly config: ConfigService,
    private readonly changes: RequirementChangesService,
  ) {}

  async parent(tx: Sql, actor: Actor, scope: Scope, write = false) {
    const context = await this.access.project(actor, scope.tenantId, scope.projectId, {
      tx,
      write,
    });
    const rows = z.array(parentSchema).parse(
      await tx.$queryRaw`
      SELECT id,version,resource_version AS resourceVersion,prd_version AS prdVersion,status,business_modules_version AS businessModulesVersion
      FROM requirements WHERE id=${scope.requirementId} AND tenant_id=${scope.tenantId} AND project_id=${scope.projectId} ${write ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`}`,
    );
    const row = rows[0];
    if (!row) throw new BusinessError(404, 'NOT_FOUND');
    return { ...row, context };
  }
  private nodes(tx: Sql, scope: Scope) {
    return tx.requirementResources.findMany({
      where: scope,
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    });
  }
  async node(tx: Sql, scope: Scope, id: string) {
    const node = await tx.requirementResources.findFirst({ where: { ...scope, id } });
    if (!node) throw new BusinessError(404, 'NOT_FOUND');
    return node;
  }
  async list(actor: Actor, scope: Scope, category: z.infer<typeof dto.resourceCategory> | 'all') {
    return this.db.$transaction(async (tx) => {
      const parent = await this.parent(tx, actor, scope);
      const context = parent.context;
      const nodes = await tx.requirementResources.findMany({
        where: { ...scope, ...(category === 'all' ? {} : { category }) },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          category: true,
          nodeType: true,
          parentId: true,
          name: true,
          sortOrder: true,
          attachmentId: true,
          contentRevision: true,
          version: true,
          createdBy: true,
          updatedBy: true,
          updatedAt: true,
        },
      });
      const ids = [...new Set(nodes.flatMap((n) => (n.attachmentId ? [n.attachmentId] : [])))];
      const files = ids.length
        ? await tx.attachments.findMany({
            where: {
              id: { in: ids },
              tenantId: scope.tenantId,
              projectId: scope.projectId,
              status: 'active',
            },
            select: {
              id: true,
              uploaderId: true,
              mimeType: true,
              sizeBytes: true,
              prototypeBundle: true,
            },
          })
        : [];
      const byId = new Map(files.map((f) => [f.id, f]));
      const editors = nodes.length
        ? await tx.users.findMany({
            where: {
              id: { in: [...new Set(nodes.map((node) => node.updatedBy))] },
            },
            select: { id: true, displayName: true },
          })
        : [];
      const editorsById = new Map(editors.map((user) => [user.id, user]));
      return dto.resourceTree.parse({
        canManage: isProjectManager(actor, context) || context.project.leaderId === actor.userId,
        treeVersion: parent.resourceVersion,
        prdVersion: parent.prdVersion,
        previewAvailable: Boolean(this.config.get<string>('REQUIREMENT_PREVIEW_ORIGIN')),
        items: nodes.map((n) => {
          const file = n.attachmentId ? byId.get(n.attachmentId) : undefined;
          return {
            ...n,
            updatedBy: editorsById.get(n.updatedBy) ?? null,
            updatedAt: n.updatedAt.toISOString(),
            uploaderId: file?.uploaderId ?? null,
            prototypeBundle: bundleInfo(file?.prototypeBundle),
            mimeType: file?.mimeType ?? null,
            sizeBytes: file ? Number(file.sizeBytes) : null,
          };
        }),
      });
    });
  }
  private version(actual: number, wanted: number) {
    if (actual !== wanted) throw new BusinessError(409, 'RESOURCE_VERSION_CONFLICT');
  }
  private async filePermission(
    tx: Sql,
    actor: Actor,
    node: RequirementResources,
    context: ProjectContext,
  ) {
    let author = node.createdBy;
    if (node.attachmentId)
      author = (
        await tx.attachments.findUniqueOrThrow({
          where: { id: node.attachmentId },
          select: { uploaderId: true },
        })
      ).uploaderId;
    this.requireAuthor(actor, context, author);
  }
  private requireAuthor(actor: Actor, context: ProjectContext, author: string) {
    if (
      actor.userId !== author &&
      !isProjectManager(actor, context) &&
      context.project.leaderId !== actor.userId
    )
      throw new BusinessError(403, 'FORBIDDEN');
  }
  private async bind(
    tx: Sql,
    actor: Actor,
    scope: Scope,
    node: RequirementResources,
    attachmentId: string,
    authorizedScope: ProjectContext,
  ) {
    const file = await tx.attachments.findFirst({
      where: {
        id: attachmentId,
        tenantId: scope.tenantId,
        projectId: scope.projectId,
        intendedRequirementId: scope.requirementId,
        purpose: node.category === 'prd' ? 'requirement_prd' : 'requirement_prototype',
        uploaderId: actor.userId,
        status: 'temp',
        uploadCompletedAt: { not: null },
        expiresAt: { gt: new Date() },
      },
    });
    if (!file) throw new BusinessError(409, 'ATTACHMENT_UNAVAILABLE');
    await this.attachments.syncReferences(
      tx,
      actor,
      {
        tenantId: scope.tenantId,
        projectId: scope.projectId,
        documentType: 'requirement_resource',
        documentId: node.id,
      },
      { mountIds: [attachmentId], markdown: '' },
      authorizedScope,
    );
  }
  private async changed(
    tx: Sql,
    actor: Actor,
    scope: Scope,
    node: RequirementResources,
    contentChanged: boolean,
    action: string,
    parent: z.infer<typeof parentSchema>,
  ) {
    await tx.requirements.updateMany({
      where: { id: scope.requirementId },
      data: {
        resourceVersion: { increment: 1 },
        ...(contentChanged && node.category === 'prd' ? { prdVersion: { increment: 1 } } : {}),
      },
    });
    if (contentChanged)
      await this.changes.record(tx, actor, scope, {
        sourceKind: node.category === 'prd' ? ('prd' as const) : ('prototype' as const),
        action:
          action === 'create'
            ? ('add' as const)
            : action === 'delete'
              ? ('delete' as const)
              : ('replace' as const),
        changedFields: ['content'],
        resourceId: node.id,
        sourceName: node.name,
      });
    await tx.requirementPreviewTickets.deleteMany({ where: { ...scope, resourceId: node.id } });
    await writeAudit(tx, {
      tenantId: scope.tenantId,
      actorUserId: actor.userId,
      action: 'requirement.resource.' + action,
      objectType: 'requirement',
      objectId: scope.requirementId,
    });
    return {
      node: { id: node.id, version: node.version, contentRevision: node.contentRevision },
      treeVersion: parent.resourceVersion + 1,
      prdVersion: parent.prdVersion + (contentChanged && node.category === 'prd' ? 1 : 0),
    };
  }
  async create(actor: Actor, scope: Scope, body: z.infer<typeof dto.resourceCreate>, key: string) {
    // PAT validation may read before the parent lock; subsequent snapshots must see the latest committed sources.
    return this.db.$transaction(
      async (tx) => {
        const parent = await this.parent(tx, actor, scope, true);
        return idempotent(
          tx,
          {
            tenantId: scope.tenantId,
            userId: actor.userId,
            scope: 'requirement.resource.create',
            key,
            method: 'POST',
            path: scope.projectId + '/' + scope.requirementId + '/resources',
            body,
            upgradeReplay: (result) => Promise.resolve(dto.resourceMutation.parse(result)),
            validateReplay: async (result) => {
              await this.node(tx, scope, result.node.id);
            },
          },
          dto.resourceMutation,
          async () => {
            this.version(parent.resourceVersion, body.treeVersion);
            const nodes = await this.nodes(tx, scope);
            if (
              nodes.filter((n) => n.category === body.category && n.nodeType === body.nodeType)
                .length >= 50
            )
              throw new BusinessError(409, 'RESOURCE_LIMIT_EXCEEDED');
            validateResourcePosition(nodes, body);
            if (body.nodeType === 'folder') {
              // Also validate the new folder's own level, not only its parent's level.
              validateResourcePosition(
                [
                  ...nodes,
                  {
                    id: 'new',
                    category: body.category,
                    nodeType: 'folder',
                    parentId: body.parentId,
                    normalizedName: '',
                  },
                ],
                { ...body, id: 'new' },
              );
            }
            const now = new Date();
            const node: RequirementResources = {
              id: newId(),
              ...scope,
              category: body.category,
              nodeType: body.nodeType,
              parentId: body.parentId,
              name: body.name,
              normalizedName: normalizedResourceName(body.name),
              sortOrder: nodes.length,
              attachmentId: body.attachmentId ?? null,
              createdBy: actor.userId,
              updatedBy: actor.userId,
              contentRevision: 1,
              version: 1,
              createdAt: now,
              updatedAt: now,
            };
            await tx.requirementResources.createMany({ data: node });
            if (body.attachmentId)
              await this.bind(tx, actor, scope, node, body.attachmentId, parent.context);
            return this.changed(tx, actor, scope, node, body.nodeType === 'file', 'create', parent);
          },
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
  async patch(actor: Actor, scope: Scope, id: string, body: z.infer<typeof dto.resourcePatch>) {
    return this.db.$transaction(async (tx) => {
      const parent = await this.parent(tx, actor, scope, true);
      this.version(parent.resourceVersion, body.treeVersion);
      const nodes = await this.nodes(tx, scope);
      const old = nodes.find((node) => node.id === id);
      if (!old) throw new BusinessError(404, 'NOT_FOUND');
      this.version(old.version, body.version);
      await this.filePermission(tx, actor, old, parent.context);
      const node = {
        ...old,
        name: body.name ?? old.name,
        normalizedName:
          body.name === undefined ? old.normalizedName : normalizedResourceName(body.name),
        parentId: body.parentId === undefined ? old.parentId : body.parentId,
        sortOrder: body.sortOrder ?? old.sortOrder,
        updatedBy: actor.userId,
        updatedAt: new Date(),
        version: old.version + 1,
      };
      validateResourcePosition(nodes, node);
      if (body.sortOrder === undefined) {
        await tx.requirementResources.updateMany({
          where: { ...scope, id },
          data: {
            name: node.name,
            normalizedName: node.normalizedName,
            parentId: node.parentId,
            updatedBy: node.updatedBy,
            updatedAt: node.updatedAt,
            version: { increment: 1 },
          },
        });
      } else {
        const siblings = nodes.filter(
          (n) => n.parentId === node.parentId && n.category === node.category && n.id !== id,
        );
        let at = siblings.findIndex((n) => n.sortOrder >= node.sortOrder);
        if (at >= 0 && node.sortOrder > old.sortOrder) at++;
        siblings.splice(at < 0 ? siblings.length : at, 0, node);
        const positions = siblings.flatMap((sibling, index) =>
          sibling.id === id || sibling.sortOrder !== index
            ? [{ id: sibling.id, sortOrder: index }]
            : [],
        );
        const order = Prisma.sql`CASE id ${Prisma.join(
          positions.map((entry) => Prisma.sql`WHEN ${entry.id} THEN ${entry.sortOrder}`),
          ' ',
        )} ELSE sort_order END`;
        // The parent requirement lock protects the entire reorder; every affected node advances once.
        await tx.$executeRaw`UPDATE requirement_resources SET
          name=CASE WHEN id=${id} THEN ${node.name} ELSE name END,
          normalized_name=CASE WHEN id=${id} THEN ${node.normalizedName} ELSE normalized_name END,
          parent_id=CASE WHEN id=${id} THEN ${node.parentId} ELSE parent_id END,
          updated_by=CASE WHEN id=${id} THEN ${actor.userId} ELSE updated_by END,
          sort_order=${order},version=version+1,updated_at=${node.updatedAt}
          WHERE tenant_id=${scope.tenantId} AND project_id=${scope.projectId} AND requirement_id=${scope.requirementId}
            AND id IN (${Prisma.join(positions.map((entry) => entry.id))})`;
      }
      return this.changed(tx, actor, scope, node, false, 'update', parent);
    });
  }
  async replace(
    actor: Actor,
    scope: Scope,
    id: string,
    body: z.infer<typeof dto.resourceReplace>,
    key: string,
  ) {
    return this.db.$transaction(
      async (tx) => {
        const parent = await this.parent(tx, actor, scope, true);
        const old = await this.node(tx, scope, id);
        await this.filePermission(tx, actor, old, parent.context);
        return idempotent(
          tx,
          {
            tenantId: scope.tenantId,
            userId: actor.userId,
            scope: 'requirement.resource.replace',
            key,
            method: 'POST',
            path: scope.projectId + '/' + scope.requirementId + '/resources/' + id,
            body,
            upgradeReplay: (result) => Promise.resolve(dto.resourceMutation.parse(result)),
          },
          dto.resourceMutation,
          async () => {
            this.version(parent.resourceVersion, body.treeVersion);
            this.version(old.version, body.version);
            if (old.nodeType !== 'file') throw new BusinessError(400, 'INVALID_FILE_TYPE');
            const node = {
              ...old,
              attachmentId: body.attachmentId,
              contentRevision: old.contentRevision + 1,
              version: old.version + 1,
              updatedBy: actor.userId,
              updatedAt: new Date(),
            };
            await tx.requirementResources.updateMany({
              where: { ...scope, id },
              data: {
                attachmentId: node.attachmentId,
                contentRevision: node.contentRevision,
                version: node.version,
                updatedBy: node.updatedBy,
                updatedAt: node.updatedAt,
              },
            });
            const hashes = await tx.attachments.findMany({
              where: {
                id: {
                  in: [old.attachmentId, body.attachmentId].filter((id): id is string =>
                    Boolean(id),
                  ),
                },
                tenantId: scope.tenantId,
                projectId: scope.projectId,
              },
              select: { id: true, sha256: true },
            });
            const byId = new Map(hashes.map((file) => [file.id, file.sha256]));
            const contentChanged = byId.get(old.attachmentId ?? '') !== byId.get(body.attachmentId);
            if (contentChanged) await this.changes.retainCurrentSourceAttachments(tx, actor, scope);
            await this.bind(tx, actor, scope, node, body.attachmentId, parent.context);
            return this.changed(tx, actor, scope, node, contentChanged, 'replace', parent);
          },
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
  async delete(actor: Actor, scope: Scope, id: string, body: z.infer<typeof dto.resourceDelete>) {
    await this.db.$transaction(
      async (tx) => {
        const parent = await this.parent(tx, actor, scope, true);
        const old = await tx.requirementResources.findFirst({ where: { ...scope, id } });
        if (!old) return;
        this.version(parent.resourceVersion, body.treeVersion);
        this.version(old.version, body.version);
        await this.filePermission(tx, actor, old, parent.context);
        if (await tx.requirementResources.count({ where: { ...scope, parentId: id } }))
          throw new BusinessError(409, 'FOLDER_NOT_EMPTY');
        if (old.nodeType === 'file')
          await this.changes.retainCurrentSourceAttachments(tx, actor, scope);
        await this.attachments.removeDocumentReferences(tx, actor, {
          tenantId: scope.tenantId,
          projectId: scope.projectId,
          documentType: 'requirement_resource',
          documentId: id,
        });
        await tx.requirementResources.deleteMany({ where: { ...scope, id } });
        await this.changed(tx, actor, scope, old, old.nodeType === 'file', 'delete', parent);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
  async file(actor: Actor, scope: Scope, id: string, signal: AbortSignal) {
    const { node, attachment } = await this.db.$transaction(async (tx) => {
      const parent = await this.parent(tx, actor, scope);
      const node = await this.node(tx, scope, id);
      if (!node.attachmentId) throw new BusinessError(400, 'INVALID_FILE_TYPE');
      const attachment = await this.attachments.readableInTransaction(
        tx,
        actor,
        scope.tenantId,
        scope.projectId,
        node.attachmentId,
        parent.context,
      );
      return { node, attachment };
    });
    const content = await this.attachments.content(
      actor,
      scope.tenantId,
      scope.projectId,
      attachment.id,
      signal,
      attachment,
    );
    return { ...content, node };
  }
  async readContent(
    actor: Actor,
    scope: Scope,
    id: string,
    category: 'prd' | 'prototype',
    signal: AbortSignal,
  ) {
    const file = await this.file(actor, scope, id, signal);
    if (file.node.category !== category) {
      file.stream.destroy();
      throw new BusinessError(400, 'INVALID_FILE_TYPE');
    }
    const chunks: Buffer[] = [];
    let size = 0;
    const limit = RESOURCE_FILE_BYTES[category];
    try {
      for await (const chunk of file.stream) {
        if (!Buffer.isBuffer(chunk) || (size += chunk.length) > limit)
          throw new BusinessError(413, 'FILE_TOO_LARGE');
        chunks.push(chunk);
      }
    } finally {
      file.stream.destroy();
    }
    const bytes = Buffer.concat(chunks);
    const markdown = archiveExtension(file.mimeType)
      ? ''
      : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    await this.db.$transaction(async (tx) => {
      await this.parent(tx, actor, scope);
      const current = await this.node(tx, scope, id);
      if (
        current.attachmentId !== file.node.attachmentId ||
        current.contentRevision !== file.node.contentRevision
      )
        throw new BusinessError(409, 'SOURCE_CHANGED');
    });
    return {
      resourceId: id,
      attachmentId: file.node.attachmentId,
      mimeType: file.mimeType,
      contentRevision: file.node.contentRevision,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      markdown,
      bytes,
    };
  }
  async text(
    actor: Actor,
    scope: Scope,
    id: string,
    category: 'prd' | 'prototype',
    signal: AbortSignal,
  ) {
    const value = await this.readContent(actor, scope, id, category, signal);
    return {
      resourceId: value.resourceId,
      contentRevision: value.contentRevision,
      sha256: value.sha256,
      markdown: value.markdown,
      headings: category === 'prd' ? resourceHeadings(value.markdown) : [],
    };
  }
  async ticket(actor: Actor, scope: Scope, id: string, revision: number, entryPath?: string) {
    const origin = this.config.get<string>('REQUIREMENT_PREVIEW_ORIGIN');
    if (!origin) throw new BusinessError(503, 'PREVIEW_NOT_CONFIGURED');
    return this.db.$transaction(async (tx) => {
      await this.parent(tx, actor, scope);
      const node = await this.node(tx, scope, id);
      if (node.category !== 'prototype' || node.nodeType !== 'file')
        throw new BusinessError(400, 'INVALID_FILE_TYPE');
      if (node.contentRevision !== revision) throw new BusinessError(409, 'SOURCE_CHANGED');
      const file = await tx.attachments.findUniqueOrThrow({
        where: { id: node.attachmentId ?? '' },
      });
      if (file.prototypeBundle) {
        const bundle = prototypeBundleSchema.parse(file.prototypeBundle);
        const entry = entryPath ?? bundle.defaultEntry;
        if (!entry || !bundle.files.some((f) => f.path === entry && f.mimeType === 'text/html'))
          throw new BusinessError(400, 'FIELD_VALIDATION', '请选择压缩包内的 HTML 入口。');
      } else if (entryPath) throw new BusinessError(400, 'FIELD_VALIDATION');
      const ticket = randomBytes(32).toString('base64url'),
        expiresAt = new Date(Date.now() + 60000);
      await tx.requirementPreviewTickets.createMany({
        data: {
          id: newId(),
          ...scope,
          resourceId: id,
          contentRevision: revision,
          actorId: actor.userId,
          sessionId: actor.sessionId,
          tokenVersion: actor.tokenVersion,
          tokenHash: createHash('sha256').update(ticket).digest('hex'),
          expiresAt,
        },
      });
      return { ticket, expiresAt: expiresAt.toISOString(), renderOrigin: origin };
    });
  }
  @Interval(60000)
  async cleanExpiredTickets() {
    if (this.config.get<string>('NODE_ENV') === 'test') return;
    const expired = await this.db.requirementPreviewTickets.findMany({
      where: { expiresAt: { lt: new Date() } },
      select: { id: true },
      orderBy: { expiresAt: 'asc' },
      take: 500,
    });
    if (expired.length)
      await this.db.requirementPreviewTickets.deleteMany({
        where: { id: { in: expired.map((t) => t.id) }, expiresAt: { lt: new Date() } },
      });
  }
}
