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
  title: z.string(),
  descriptionMd: z.string().nullable(),
  acceptanceCriteriaMd: z.string().nullable(),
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
    await this.access.project(actor, scope.tenantId, scope.projectId, { tx, write });
    const rows = z.array(parentSchema).parse(
      await tx.$queryRaw`
      SELECT id,version,resource_version AS resourceVersion,prd_version AS prdVersion,title,description_md AS descriptionMd,acceptance_criteria_md AS acceptanceCriteriaMd
      FROM requirements WHERE id=${scope.requirementId} AND tenant_id=${scope.tenantId} AND project_id=${scope.projectId} ${write ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`}`,
    );
    const row = rows[0];
    if (!row) throw new BusinessError(404, 'NOT_FOUND');
    return row;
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
  private async view(tx: Sql, node: RequirementResources) {
    const file = node.attachmentId
      ? await tx.attachments.findFirst({
          where: { id: node.attachmentId, tenantId: node.tenantId, projectId: node.projectId },
        })
      : null;
    return dto.resourceNode.parse({
      ...node,
      uploaderId: file?.uploaderId ?? null,
      updatedAt: node.updatedAt.toISOString(),
      prototypeBundle: bundleInfo(file?.prototypeBundle),
      mimeType: file?.mimeType ?? null,
      sizeBytes: file ? Number(file.sizeBytes) : null,
    });
  }
  async list(actor: Actor, scope: Scope, category: z.infer<typeof dto.resourceCategory>) {
    return this.db.$transaction(async (tx) => {
      const parent = await this.parent(tx, actor, scope);
      const context = await this.access.project(actor, scope.tenantId, scope.projectId, { tx });
      const nodes = await this.nodes(tx, scope);
      const ids = nodes.flatMap((n) => (n.attachmentId ? [n.attachmentId] : []));
      const files = await tx.attachments.findMany({
        where: {
          id: { in: ids },
          tenantId: scope.tenantId,
          projectId: scope.projectId,
          status: 'active',
        },
      });
      const byId = new Map(files.map((f) => [f.id, f]));
      return dto.resourceTree.parse({
        canManage:
          ['owner', 'admin'].includes(context.member.role) ||
          context.project.leaderId === actor.userId,
        treeVersion: parent.resourceVersion,
        prdVersion: parent.prdVersion,
        previewAvailable: Boolean(this.config.get<string>('REQUIREMENT_PREVIEW_ORIGIN')),
        items: nodes
          .filter((n) => n.category === category)
          .map((n) => {
            const file = n.attachmentId ? byId.get(n.attachmentId) : undefined;
            return {
              ...n,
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
  private async filePermission(tx: Sql, actor: Actor, scope: Scope, node: RequirementResources) {
    const access = await this.access.project(actor, scope.tenantId, scope.projectId, {
      tx,
      write: true,
    });
    let author = node.createdBy;
    if (node.attachmentId)
      author = (await tx.attachments.findUniqueOrThrow({ where: { id: node.attachmentId } }))
        .uploaderId;
    this.requireAuthor(actor, access, author);
  }
  private requireAuthor(actor: Actor, context: ProjectContext, author: string) {
    if (
      actor.userId !== author &&
      !['owner', 'admin'].includes(context.member.role) &&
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
    );
  }
  private async changed(
    tx: Sql,
    actor: Actor,
    scope: Scope,
    node: RequirementResources,
    contentChanged: boolean,
    action: string,
  ) {
    const parent = await tx.requirements.update({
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
      node: await this.view(tx, node),
      treeVersion: parent.resourceVersion,
      prdVersion: parent.prdVersion,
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
            const node = await tx.requirementResources.create({
              data: {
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
              },
            });
            if (body.attachmentId) await this.bind(tx, actor, scope, node, body.attachmentId);
            return this.changed(tx, actor, scope, node, body.nodeType === 'file', 'create');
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
      const old = await this.node(tx, scope, id);
      this.version(old.version, body.version);
      const next = { ...old, ...body };
      validateResourcePosition(await this.nodes(tx, scope), next);
      let node = await tx.requirementResources.update({
        where: { id },
        data: {
          name: body.name,
          normalizedName: body.name === undefined ? undefined : normalizedResourceName(body.name),
          parentId: body.parentId,
          sortOrder: body.sortOrder,
          updatedBy: actor.userId,
          version: { increment: 1 },
        },
      });
      if (body.sortOrder !== undefined) {
        const siblings = (await this.nodes(tx, scope)).filter(
          (n) => n.parentId === node.parentId && n.category === node.category && n.id !== id,
        );
        const targetOrder = body.sortOrder;
        let at = siblings.findIndex((n) => n.sortOrder >= targetOrder);
        if (at >= 0 && targetOrder > old.sortOrder) at++;
        siblings.splice(at < 0 ? siblings.length : at, 0, node);
        for (const [index, sibling] of siblings.entries())
          if (sibling.sortOrder !== index)
            await tx.requirementResources.update({
              where: { id: sibling.id },
              data: {
                sortOrder: index,
                ...(sibling.id === id ? {} : { version: { increment: 1 } }),
              },
            });
        node = await this.node(tx, scope, id);
      }
      return this.changed(tx, actor, scope, node, false, 'update');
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
        await this.filePermission(tx, actor, scope, old);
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
          },
          dto.resourceMutation,
          async () => {
            this.version(parent.resourceVersion, body.treeVersion);
            this.version(old.version, body.version);
            if (old.nodeType !== 'file') throw new BusinessError(400, 'INVALID_FILE_TYPE');
            const node = await tx.requirementResources.update({
              where: { id },
              data: {
                attachmentId: body.attachmentId,
                contentRevision: { increment: 1 },
                version: { increment: 1 },
                updatedBy: actor.userId,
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
            await this.bind(tx, actor, scope, node, body.attachmentId);
            return this.changed(tx, actor, scope, node, contentChanged, 'replace');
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
        await this.filePermission(tx, actor, scope, old);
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
        await tx.requirementResources.delete({ where: { id } });
        await this.changed(tx, actor, scope, old, old.nodeType === 'file', 'delete');
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
  async file(actor: Actor, scope: Scope, id: string, signal: AbortSignal) {
    const node = await this.db.$transaction(async (tx) => {
      await this.parent(tx, actor, scope);
      return this.node(tx, scope, id);
    });
    if (!node.attachmentId) throw new BusinessError(400, 'INVALID_FILE_TYPE');
    const content = await this.attachments.content(
      actor,
      scope.tenantId,
      scope.projectId,
      node.attachmentId,
      signal,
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
    const limit = category === 'prd' ? 1024 * 1024 : 5 * 1024 * 1024;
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
    const markdown =
      file.mimeType === 'application/zip'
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
          throw new BusinessError(400, 'FIELD_VALIDATION', '请选择 ZIP 包内的 HTML 入口。');
      } else if (entryPath) throw new BusinessError(400, 'FIELD_VALIDATION');
      const ticket = randomBytes(32).toString('base64url'),
        expiresAt = new Date(Date.now() + 60000);
      await tx.requirementPreviewTickets.create({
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
