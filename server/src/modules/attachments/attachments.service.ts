import { archiveExtension } from './prototype-format.js';
import { MAX_FILE_BYTES, RESOURCE_FILE_BYTES } from './attachment-limits.js';
import { extractPrototypeBundle, prototypeBundleSchema, bundleInfo } from './prototype-bundle.js';
import type { PrototypeBundle } from './prototype-bundle.js';
import { isProjectManager } from '../access/project-permissions.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import type { Multipart } from '@fastify/multipart';
import { Prisma } from '@prisma/client';
import type { Attachments } from '@prisma/client';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm, readdir, lstat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { newId } from '../../common/utils/id.js';
import { writeAudit } from '../../common/utils/audit.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { StorageProvider } from '../../infrastructure/storage/storage.provider.js';
import { AccessService } from '../access/access.service.js';
import type { ProjectContext } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { jobHandler } from '../jobs/job-handler.js';
import { JobsScheduler } from '../jobs/jobs.scheduler.js';
import {
  attachmentDocument,
  documentTable,
  hasLiveReference,
  hasLiveReferences,
  requireDocumentEdit,
} from './attachment-document.js';
import type { AttachmentDocument } from './attachment-document.js';
import { documentTypeSchema, referenceInputSchema } from './dto/attachments.dto.js';
import { inlineAttachmentReferences } from './markdown-references.js';
import { IMAGE_MIMES, validateFile, validateResourceFile } from './file-validation.js';

const BUNDLE_UPLOAD_CONCURRENCY = 4;
const TEMP_LIFETIME = 24 * 60 * 60 * 1000;
const TEMP_PREFIX = 'krflow-upload-';
const jobPayload = z.object({ attachmentId: z.uuidv7() }).strict();
const lockedAttachmentSchema = z.object({
  prototypeBundle: z.preprocess(
    (value): unknown => (typeof value === 'string' ? JSON.parse(value) : value),
    prototypeBundleSchema.nullable(),
  ),
  id: z.string(),
  tenantId: z.string(),
  projectId: z.string(),
  uploaderId: z.string(),
  storageKey: z.string(),
  originalName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.bigint(),
  sha256: z.string().nullable(),
  purpose: z.string(),
  intendedRequirementId: z.string().nullable(),
  status: z.string(),
  uploadCompletedAt: z.date().nullable(),
  expiresAt: z.date().nullable(),
  activatedAt: z.date().nullable(),
  deletedAt: z.date().nullable(),
  cleanedAt: z.date().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
const refSchema = z.object({ id: z.string(), attachmentId: z.string(), referenceType: z.string() });
type Sql = Prisma.TransactionClient;

@Injectable()
export class AttachmentsService implements OnModuleInit {
  private uploads = 0;
  private reads = 0;
  private readonly tenantUploads = new Map<string, number>();
  private readonly tenantReads = new Map<string, number>();

  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly storage: StorageProvider,
    private readonly scheduler: JobsScheduler,
  ) {}

  async onModuleInit() {
    const handlers = this.handlers();
    this.scheduler.register('attachment_temp_cleanup', handlers.attachment_temp_cleanup);
    this.scheduler.register('attachment_delete_retry', handlers.attachment_delete_retry);
    // Only stale, application-owned receive spools, never shared storage or business files.
    for (const entry of await readdir(tmpdir(), { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith(TEMP_PREFIX)) continue;
      const path = join(tmpdir(), entry.name);
      try {
        if ((await lstat(path)).mtimeMs < Date.now() - 3600_000)
          await rm(path, { recursive: true, force: true });
      } catch {
        /* Another instance may have removed the same abandoned spool. */
      }
    }
  }

  private available() {
    if (!this.storage.configured()) throw new BusinessError(503, 'STORAGE_NOT_CONFIGURED');
  }
  private slot(kind: 'upload' | 'read', tenantId: string) {
    // Bounded, not scarce: inline body images and parallel team uploads share
    // the read/upload budget, so keep headroom over single-user worst cases.
    const limits = kind === 'upload' ? { total: 8, perTenant: 4 } : { total: 32, perTenant: 16 };
    const map = kind === 'upload' ? this.tenantUploads : this.tenantReads;
    const current = kind === 'upload' ? this.uploads : this.reads;
    if (current >= limits.total || (map.get(tenantId) ?? 0) >= limits.perTenant)
      throw new BusinessError(429, 'FILE_CAPACITY_EXCEEDED');
    if (kind === 'upload') this.uploads++;
    else this.reads++;
    map.set(tenantId, (map.get(tenantId) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (kind === 'upload') this.uploads--;
      else this.reads--;
      const count = (map.get(tenantId) ?? 1) - 1;
      if (count) map.set(tenantId, count);
      else map.delete(tenantId);
    };
  }

  private view(row: Attachments) {
    return {
      prototypeBundle: bundleInfo(row.prototypeBundle),
      id: row.id,
      originalName: row.originalName,
      mimeType: row.mimeType,
      sizeBytes: Number(row.sizeBytes),
      uploaderId: row.uploaderId,
      status: row.status,
      expiresAt: row.status === 'temp' ? (row.expiresAt?.toISOString() ?? null) : null,
      createdAt: row.createdAt.toISOString(),
      contentPath: `/api/tenants/${row.tenantId}/projects/${row.projectId}/attachments/${row.id}/content`,
      stableReference: 'aiflow-attachment:' + row.id,
    };
  }

  private async locked(tx: Sql, tenantId: string, projectId: string, id: string) {
    // Read the data with the lock, not a later Prisma snapshot read under REPEATABLE READ.
    const [row] = z.array(lockedAttachmentSchema).parse(
      await tx.$queryRaw`
      SELECT id,tenant_id AS tenantId,project_id AS projectId,uploader_id AS uploaderId,
      storage_key AS storageKey,original_name AS originalName,mime_type AS mimeType,size_bytes AS sizeBytes,
      sha256,prototype_bundle_json AS prototypeBundle,purpose,intended_requirement_id AS intendedRequirementId,status,upload_completed_at AS uploadCompletedAt,expires_at AS expiresAt,activated_at AS activatedAt,
      deleted_at AS deletedAt,cleaned_at AS cleanedAt,created_at AS createdAt,updated_at AS updatedAt
      FROM attachments WHERE id=${id} AND tenant_id=${tenantId} AND project_id=${projectId} FOR UPDATE`,
    );
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }

  private async lockedMany(tx: Sql, tenantId: string, projectId: string, ids: readonly string[]) {
    if (!ids.length) return [];
    const rows = z.array(lockedAttachmentSchema).parse(
      await tx.$queryRaw`
      SELECT id,tenant_id AS tenantId,project_id AS projectId,uploader_id AS uploaderId,
      storage_key AS storageKey,original_name AS originalName,mime_type AS mimeType,size_bytes AS sizeBytes,
      sha256,prototype_bundle_json AS prototypeBundle,purpose,intended_requirement_id AS intendedRequirementId,status,upload_completed_at AS uploadCompletedAt,expires_at AS expiresAt,activated_at AS activatedAt,
      deleted_at AS deletedAt,cleaned_at AS cleanedAt,created_at AS createdAt,updated_at AS updatedAt
      FROM attachments FORCE INDEX(PRIMARY) WHERE id IN (${Prisma.join(ids)}) AND tenant_id=${tenantId} AND project_id=${projectId} ORDER BY id FOR UPDATE`,
    );
    if (rows.length !== ids.length) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return rows;
  }

  private currentRefs(tx: Sql, doc: AttachmentDocument) {
    return tx.$queryRaw`SELECT id,attachment_id AS attachmentId,reference_type AS referenceType FROM attachment_references
      WHERE tenant_id=${doc.tenantId} AND project_id=${doc.projectId} AND document_type=${doc.documentType} AND document_id=${doc.documentId} FOR SHARE`.then(
      (rows) => z.array(refSchema).parse(rows),
    );
  }

  private async referenced(tx: Sql, id: string) {
    const rows = await tx.$queryRaw<
      unknown[]
    >`SELECT id FROM attachment_references WHERE attachment_id=${id} LIMIT 1 FOR SHARE`;
    return rows.length > 0;
  }

  private async queueDelete(tx: Sql, id: string) {
    // A late cloud completion must reopen even an already-succeeded/running delete. The old
    // worker then loses its runToken CAS; the new attempt deletes the same immutable Key.
    await this.queueDeleteMany(tx, [id]);
  }

  private async queueDeleteMany(tx: Sql, ids: readonly string[]) {
    if (!ids.length) return;
    const values = ids.map(
      (id) =>
        Prisma.sql`(${newId()},'attachment_delete_retry',JSON_OBJECT('attachmentId',${id}),'pending',UTC_TIMESTAMP(3),${'attachment.delete.' + id},UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))`,
    );
    await tx.$executeRaw`INSERT INTO jobs(id,type,payload_json,status,run_at,dedupe_key,created_at,updated_at)
      VALUES ${Prisma.join(values)} ON DUPLICATE KEY UPDATE status='pending',run_at=UTC_TIMESTAMP(3),attempts=0,
      run_token=NULL,locked_by=NULL,locked_at=NULL,lease_expires_at=NULL,last_error=NULL,updated_at=UTC_TIMESTAMP(3)`;
  }

  private async invalidate(id: string, tenantId: string, projectId: string) {
    await this.db.$transaction(async (tx) => {
      const row = await this.locked(tx, tenantId, projectId, id);
      if (row.status === 'active') return;
      await tx.attachments.update({
        where: { id },
        data: { status: 'deleted', deletedAt: row.deletedAt ?? new Date(), cleanedAt: null },
      });
      await this.queueDelete(tx, id);
    });
  }

  async upload(
    actor: Actor,
    tenantId: string,
    projectId: string,
    parts: AsyncIterableIterator<Multipart>,
    requestSignal: AbortSignal,
    resource?: { requirementId: string; category: 'prd' | 'prototype' },
  ) {
    await this.access.project(actor, tenantId, projectId, { write: true });
    const requireResourceParent = async (tx: Sql) => {
      if (!resource) return;
      const parents = await tx.$queryRaw<
        unknown[]
      >`SELECT id FROM requirements WHERE id=${resource.requirementId} AND tenant_id=${tenantId} AND project_id=${projectId} FOR SHARE`;
      if (!parents.length) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    };
    if (resource) await this.db.$transaction(requireResourceParent);
    const maxBytes = resource ? RESOURCE_FILE_BYTES[resource.category] : MAX_FILE_BYTES;
    this.available();
    const release = this.slot('upload', tenantId);
    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(30_000)]);
    let directory: string | undefined, intentId: string | undefined;
    try {
      directory = await mkdtemp(join(tmpdir(), TEMP_PREFIX));
      const path = join(directory, 'payload');
      let name: string | undefined,
        declaration: string | undefined,
        size = 0;
      const hash = createHash('sha256');
      const tooLarge = () =>
        new BusinessError(
          413,
          'FILE_TOO_LARGE',
          resource?.category === 'prototype' ? '单份交互稿不能超过 20 MiB。' : undefined,
        );
      for await (const part of parts) {
        signal.throwIfAborted();
        if (part.type !== 'file' || part.fieldname !== 'file' || name !== undefined) {
          if (part.type === 'file') part.file.destroy();
          throw new BusinessError(400, 'INVALID_MULTIPART');
        }
        name = part.filename;
        declaration = part.mimetype;
        const meter = new Transform({
          transform(chunk: unknown, _encoding, callback) {
            if (!Buffer.isBuffer(chunk))
              return callback(new BusinessError(400, 'INVALID_MULTIPART'));
            size += chunk.length;
            if (size > maxBytes) return callback(tooLarge());
            hash.update(chunk);
            callback(null, chunk);
          },
        });
        await pipeline(part.file, meter, createWriteStream(path, { flags: 'wx', mode: 0o600 }), {
          signal,
        });
        if (part.file.truncated) throw tooLarge();
      }
      if (name === undefined || declaration === undefined)
        throw new BusinessError(400, 'INVALID_MULTIPART');
      const mime = resource
        ? await validateResourceFile(path, name, declaration, size, signal, resource.category)
        : await validateFile(path, name, declaration, size, signal);
      const bundle =
        resource?.category === 'prototype' && archiveExtension(mime)
          ? await extractPrototypeBundle(path, directory, signal, mime)
          : null;
      const id = newId();
      const expiresAt = new Date(Date.now() + TEMP_LIFETIME);
      const storageKey = `tenants/${tenantId}/projects/${projectId}/${id}/${newId()}`;
      const bundleFiles =
        bundle?.files.map((file, index) => ({ ...file, key: storageKey + '/bundle/' + index })) ??
        [];
      const manifest = bundle
        ? {
            version: 1 as const,
            defaultEntry: bundle.defaultEntry,
            files: bundleFiles.map((file) => ({
              path: file.path,
              mimeType: file.mimeType,
              size: file.size,
              sha256: file.sha256,
              key: file.key,
            })),
          }
        : null;
      await this.db.$transaction(async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx, write: true });
        await requireResourceParent(tx);
        await tx.attachments.create({
          data: {
            id,
            tenantId,
            projectId,
            uploaderId: actor.userId,
            storageKey,
            ...(manifest ? { prototypeBundle: manifest } : {}),
            purpose: resource
              ? resource.category === 'prd'
                ? 'requirement_prd'
                : 'requirement_prototype'
              : 'general',
            intendedRequirementId: resource?.requirementId ?? null,
            originalName: name,
            mimeType: mime,
            sizeBytes: size,
            sha256: hash.digest('hex'),
            expiresAt,
          },
        });
        await tx.jobs.create({
          data: {
            id: newId(),
            type: 'attachment_temp_cleanup',
            payloadJson: { attachmentId: id },
            status: 'pending',
            runAt: expiresAt,
            dedupeKey: 'attachment.temp.' + id,
          },
        });
      });
      intentId = id;
      await this.storage.upload(storageKey, path, mime, signal);
      // Original archive is stored; release its temp file before uploading extracted members.
      await rm(path, { force: true }).catch(() => undefined);
      for (let offset = 0; offset < bundleFiles.length; offset += BUNDLE_UPLOAD_CONCURRENCY) {
        const results = await Promise.allSettled(
          bundleFiles.slice(offset, offset + BUNDLE_UPLOAD_CONCURRENCY).map(async (file) => {
            await this.storage.upload(file.key, file.localPath, file.mimeType, signal);
            await rm(file.localPath, { force: true }).catch(() => undefined);
          }),
        );
        const failed = results.find((result) => result.status === 'rejected');
        if (failed?.status === 'rejected') throw failed.reason;
      }
      // A lifecycle change may invalidate the durable intent while the SDK call is in flight.
      // Reject that confirmed state before opening the short finalization transaction; the
      // locked check below remains the authority for changes racing this consistent read.
      const intent = await this.db.attachments.findFirst({
        where: { id, tenantId, projectId },
        select: { status: true, uploadCompletedAt: true, expiresAt: true },
      });
      if (
        !intent ||
        intent.status !== 'temp' ||
        intent.uploadCompletedAt ||
        !intent.expiresAt ||
        intent.expiresAt <= new Date()
      ) {
        throw new BusinessError(409, 'UPLOAD_INVALIDATED');
      }
      try {
        return await this.db.$transaction(async (tx) => {
          await this.access.project(actor, tenantId, projectId, { tx, write: true });
          await requireResourceParent(tx);
          const row = await this.locked(tx, tenantId, projectId, id);
          if (
            row.status !== 'temp' ||
            row.uploadCompletedAt ||
            !row.expiresAt ||
            row.expiresAt <= new Date()
          )
            throw new BusinessError(409, 'UPLOAD_INVALIDATED');
          const completed = await tx.attachments.updateMany({
            where: { id, status: 'temp', uploadCompletedAt: null },
            data: { uploadCompletedAt: new Date() },
          });
          if (completed.count !== 1) throw new BusinessError(409, 'UPLOAD_INVALIDATED');
          const result = await tx.attachments.findUniqueOrThrow({ where: { id } });
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'attachment.upload',
            objectType: 'attachment',
            objectId: id,
          });
          return this.view(result);
        });
      } catch (error) {
        // Archive/revoke/disable win even if immediately undone before the SDK settles.
        if (error instanceof BusinessError) throw new BusinessError(409, 'UPLOAD_INVALIDATED');
        throw error;
      }
    } catch (error) {
      if (intentId) {
        try {
          await this.invalidate(intentId, tenantId, projectId);
        } catch {
          /* Original durable expiry intent survives a database outage. */
        }
      }
      if (error instanceof BusinessError) throw error;
      if (signal.aborted) throw new BusinessError(408, 'UPLOAD_ABORTED');
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        typeof error.code === 'string' &&
        error.code.startsWith('FST_')
      )
        throw new BusinessError(error.code.includes('TOO_LARGE') ? 413 : 400, 'INVALID_MULTIPART');
      throw new BusinessError(503, 'STORAGE_UNAVAILABLE');
    } finally {
      try {
        if (directory) await rm(directory, { recursive: true, force: true });
      } finally {
        release();
      }
    }
  }

  async list(
    actor: Actor,
    tenantId: string,
    projectId: string,
    query: Pick<AttachmentDocument, 'documentType' | 'documentId'>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      await attachmentDocument(tx, { tenantId, projectId, ...query });
      const refs = await tx.attachmentReferences.findMany({
        where: {
          tenantId,
          projectId,
          ...query,
          referenceType: 'mount',
          attachmentIdRelation: { status: 'active', uploadCompletedAt: { not: null } },
        },
        include: { attachmentIdRelation: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 201,
      });
      return {
        items: refs.map((ref) => ({
          ...this.view(ref.attachmentIdRelation),
          referenceId: ref.id,
          referenceType: ref.referenceType,
        })),
      };
    });
  }

  private async readable(actor: Actor, tenantId: string, projectId: string, id: string) {
    return this.db.$transaction((tx) =>
      this.readableInTransaction(tx, actor, tenantId, projectId, id),
    );
  }

  /** Internal composition only: the supplied scope was read for this actor in this transaction. */
  async readableInTransaction(
    tx: Sql,
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    authorizedScope?: ProjectContext,
  ) {
    if (
      authorizedScope?.tenant.id !== tenantId ||
      authorizedScope.project.tenantId !== tenantId ||
      authorizedScope.project.id !== projectId ||
      authorizedScope.member.userId !== actor.userId ||
      authorizedScope.projectMember?.userId !== actor.userId
    )
      await this.access.project(actor, tenantId, projectId, { tx });
    const row = await tx.attachments.findFirst({
      where: { id, tenantId, projectId, uploadCompletedAt: { not: null } },
    });
    if (!row || row.status === 'deleted') throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    if (
      row.purpose !== 'general' &&
      !(await tx.requirements.findFirst({
        where: { id: row.intendedRequirementId ?? '', tenantId, projectId },
        select: { id: true },
      }))
    )
      throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    if (row.status === 'temp') {
      if (row.uploaderId !== actor.userId || !row.expiresAt || row.expiresAt <= new Date())
        throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    } else if (row.status !== 'active' || !(await hasLiveReference(tx, tenantId, projectId, id)))
      throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }

  async content(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    requestSignal: AbortSignal,
    // Fresh metadata from readableInTransaction in the same initial read phase; never a cache.
    initialRead?: Attachments,
  ) {
    const row =
      initialRead?.id === id &&
      initialRead.tenantId === tenantId &&
      initialRead.projectId === projectId
        ? initialRead
        : await this.readable(actor, tenantId, projectId, id);
    this.available();
    const release = this.slot('read', tenantId);
    try {
      const stream = await this.storage.read(row.storageKey, requestSignal);
      stream.once('close', release);
      stream.once('end', release);
      stream.once('error', release);
      try {
        await this.readable(actor, tenantId, projectId, id);
      } catch (error) {
        stream.destroy();
        throw error;
      }
      if (stream.destroyed) throw new BusinessError(503, 'STORAGE_UNAVAILABLE');
      return {
        stream,
        mimeType: row.mimeType,
        originalName: row.originalName,
        size: Number(row.sizeBytes),
      };
    } catch (error) {
      release();
      if (error instanceof BusinessError) throw error;
      throw new BusinessError(503, 'STORAGE_UNAVAILABLE');
    }
  }

  private resolvePrototypeFile(row: Attachments, path: string | undefined) {
    if (!row.prototypeBundle) throw new BusinessError(400, 'INVALID_FILE_TYPE');
    const bundle = prototypeBundleSchema.parse(row.prototypeBundle);
    const entry = path ?? bundle.defaultEntry;
    if (!entry) throw new BusinessError(400, 'FIELD_VALIDATION', '请选择压缩包内的 HTML 入口。');
    const file = bundle.files.find((item) => item.path === entry);
    if (!file) throw new BusinessError(404, 'NOT_FOUND');
    return file;
  }

  /** Authorize and resolve one bundle member inside the caller's transaction. */
  async resolvePrototypeAsset(
    tx: Prisma.TransactionClient,
    actor: Actor,
    target: {
      tenantId: string;
      projectId: string;
      attachmentId: string;
      path: string;
      authorizedScope: ProjectContext;
    },
  ) {
    const { tenantId, projectId, attachmentId, path, authorizedScope } = target;
    const row = await this.readableInTransaction(
      tx,
      actor,
      tenantId,
      projectId,
      attachmentId,
      authorizedScope,
    );
    return this.resolvePrototypeFile(row, path);
  }

  /** The caller consumes or destroys the stream. Its terminal events release the read slot. */
  async prototypeStream(
    tenantId: string,
    file: PrototypeBundle['files'][number],
    signal: AbortSignal,
  ) {
    this.available();
    const release = this.slot('read', tenantId);
    try {
      const stream = await this.storage.read(file.key, signal);
      if (stream.destroyed) throw new BusinessError(503, 'STORAGE_UNAVAILABLE');
      stream.once('close', release);
      stream.once('end', release);
      stream.once('error', release);
      return stream;
    } catch (error) {
      release();
      throw error;
    }
  }

  private async openPrototypeHtml(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    path: string | undefined,
    signal: AbortSignal,
  ) {
    const row = await this.readable(actor, tenantId, projectId, id);
    const file = this.resolvePrototypeFile(row, path);
    if (file.mimeType !== 'text/html') throw new BusinessError(400, 'INVALID_FILE_TYPE');
    const stream = await this.prototypeStream(tenantId, file, signal);
    try {
      await this.readable(actor, tenantId, projectId, id);
      signal.throwIfAborted();
      if (stream.destroyed) throw new BusinessError(503, 'STORAGE_UNAVAILABLE');
      return { stream, ...file };
    } catch (error) {
      stream.destroy();
      throw error;
    }
  }

  async prototypeText(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    path: string | undefined,
    signal: AbortSignal,
  ) {
    const file = await this.openPrototypeHtml(actor, tenantId, projectId, id, path, signal);
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      for await (const chunk of file.stream) {
        if (!Buffer.isBuffer(chunk) || (size += chunk.length) > RESOURCE_FILE_BYTES.prototype)
          throw new BusinessError(413, 'FILE_TOO_LARGE');
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks);
      if (size !== file.size || createHash('sha256').update(bytes).digest('hex') !== file.sha256)
        throw new BusinessError(409, 'SOURCE_CHANGED');
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } finally {
      file.stream.destroy();
    }
  }

  async delete(actor: Actor, tenantId: string, projectId: string, id: string) {
    await this.db.$transaction(async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
      const row = await this.locked(tx, tenantId, projectId, id);
      const manager = isProjectManager(actor, scope);
      if (row.uploaderId !== actor.userId && !manager)
        throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
      if (row.status === 'deleted') return;
      if (await this.referenced(tx, id)) throw new BusinessError(409, 'ATTACHMENT_IN_USE');
      await tx.attachments.update({
        where: { id },
        data: { status: 'deleted', deletedAt: new Date() },
      });
      await this.queueDelete(tx, id);
      await writeAudit(tx, {
        tenantId,
        actorUserId: actor.userId,
        action: 'attachment.delete',
        objectType: 'attachment',
        objectId: id,
      });
    });
  }

  private async orphanMany(tx: Sql, tenantId: string, projectId: string, ids: readonly string[]) {
    if (!ids.length) return;
    const rows = z.array(z.object({ id: z.string() })).parse(
      await tx.$queryRaw`
      SELECT a.id FROM attachments a LEFT JOIN attachment_references r ON r.attachment_id=a.id
      WHERE a.tenant_id=${tenantId} AND a.project_id=${projectId} AND a.id IN (${Prisma.join(ids)}) AND r.id IS NULL ORDER BY a.id FOR SHARE`,
    );
    if (!rows.length) return;
    await tx.attachments.updateMany({
      where: {
        id: { in: rows.map((row) => row.id) },
        tenantId,
        projectId,
        status: { not: 'deleted' },
      },
      data: { status: 'deleted', deletedAt: new Date() },
    });
    await this.queueDeleteMany(
      tx,
      rows.map((row) => row.id),
    );
  }

  /** Caller locks/authorizes the real source document first. No external I/O occurs here.
   * `authorizedScope` must come from a `write:true` authorization of the same project inside the
   * same transaction; it only avoids repeating those queries, and is ignored when it does not match.
   */
  async syncReferences(
    tx: Sql,
    actor: Actor,
    document: AttachmentDocument,
    input: { mountIds: readonly string[]; markdown: string },
    authorizedScope?: ProjectContext,
  ): Promise<void> {
    const parsed = referenceInputSchema.parse(input);
    const scope =
      authorizedScope &&
      authorizedScope.project.id === document.projectId &&
      authorizedScope.project.tenantId === document.tenantId
        ? authorizedScope
        : await this.access.project(actor, document.tenantId, document.projectId, {
            tx,
            write: true,
          });
    const source = await attachmentDocument(tx, document, true);
    requireDocumentEdit(actor, document, source, scope);
    const resource =
      document.documentType === 'requirement_resource'
        ? await tx.requirementResources.findFirstOrThrow({
            where: {
              id: document.documentId,
              tenantId: document.tenantId,
              projectId: document.projectId,
            },
          })
        : null;
    const bodyReferences = inlineAttachmentReferences(parsed.markdown);
    const inline = new Set(bodyReferences.ids);
    const images = new Set(bodyReferences.imageIds);
    const mounts = new Set(parsed.mountIds.map((id) => id.toLowerCase()));
    const refs = await this.currentRefs(tx, document);
    const ids = [
      ...new Set([...inline, ...mounts, ...refs.map((r) => r.attachmentId.toLowerCase())]),
    ].sort();
    const rows = await this.lockedMany(tx, document.tenantId, document.projectId, ids);
    const activeIds = rows
      .filter((row) => row.status === 'active' && (mounts.has(row.id) || inline.has(row.id)))
      .map((row) => row.id);
    const live = await hasLiveReferences(tx, document.tenantId, document.projectId, activeIds);
    for (const row of rows) {
      const id = row.id;
      if (!inline.has(id) && !mounts.has(id)) continue;
      if (
        resource
          ? row.intendedRequirementId !== resource.requirementId ||
            row.purpose !==
              (resource.category === 'prd' ? 'requirement_prd' : 'requirement_prototype')
          : row.purpose !== 'general'
      )
        throw new BusinessError(400, 'INVALID_FILE_TYPE');
      if (!row.uploadCompletedAt || !['temp', 'active'].includes(row.status))
        throw new BusinessError(409, 'ATTACHMENT_UNAVAILABLE');
      if (
        row.status === 'temp' &&
        (row.uploaderId !== actor.userId || !row.expiresAt || row.expiresAt <= new Date())
      )
        throw new BusinessError(409, 'ATTACHMENT_UNAVAILABLE');
      if (row.status === 'active' && !live.has(id))
        throw new BusinessError(409, 'ATTACHMENT_UNAVAILABLE');
      if (images.has(id) && !IMAGE_MIMES.has(row.mimeType))
        throw new BusinessError(400, 'INLINE_IMAGE_REQUIRED');
    }
    const removed = refs.filter(
      (ref) =>
        !(ref.referenceType === 'inline' ? inline : mounts).has(ref.attachmentId.toLowerCase()),
    );
    if (removed.length)
      await tx.attachmentReferences.deleteMany({
        where: {
          id: { in: removed.map((ref) => ref.id) },
          tenantId: document.tenantId,
          projectId: document.projectId,
        },
      });
    const existing = new Set(
      refs.map((ref) => ref.attachmentId.toLowerCase() + ':' + ref.referenceType),
    );
    const added: Prisma.AttachmentReferencesCreateManyInput[] = [];
    for (const [kind, wanted] of [
      ['mount', mounts],
      ['inline', inline],
    ] as const)
      for (const id of wanted) {
        if (!existing.has(id + ':' + kind))
          added.push({
            id: newId(),
            ...document,
            attachmentId: id,
            referenceType: kind,
            createdBy: actor.userId,
          });
      }
    if (added.length) await tx.attachmentReferences.createMany({ data: added });
    const tempIds = rows
      .filter((row) => row.status === 'temp' && (mounts.has(row.id) || inline.has(row.id)))
      .map((row) => row.id);
    if (tempIds.length) {
      const now = new Date();
      const changed = await tx.attachments.updateMany({
        where: {
          id: { in: tempIds },
          tenantId: document.tenantId,
          projectId: document.projectId,
          status: 'temp',
          uploadCompletedAt: { not: null },
          expiresAt: { gt: now },
        },
        data: { status: 'active', activatedAt: now, expiresAt: null },
      });
      if (changed.count !== tempIds.length) throw new BusinessError(409, 'ATTACHMENT_UNAVAILABLE');
    }
    await this.orphanMany(tx, document.tenantId, document.projectId, [
      ...new Set(removed.map((ref) => ref.attachmentId.toLowerCase())),
    ]);
  }

  /** Source deletion permission and source row locks belong to the calling document service. */
  async removeDocumentReferences(
    tx: Sql,
    actor: Actor,
    document: AttachmentDocument,
  ): Promise<void> {
    await this.access.project(actor, document.tenantId, document.projectId, { tx, write: true });
    await attachmentDocument(tx, document);
    const refs = await this.currentRefs(tx, document);
    const ids = [...new Set(refs.map((r) => r.attachmentId))].sort();
    await this.lockedMany(tx, document.tenantId, document.projectId, ids);
    await tx.attachmentReferences.deleteMany({ where: document });
    await this.orphanMany(tx, document.tenantId, document.projectId, ids);
  }

  async removeRequirementResourceReferences(
    tx: Sql,
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
  ) {
    await this.access.project(actor, tenantId, projectId, { tx, write: true });
    const resources = await tx.requirementResources.findMany({
      where: { tenantId, projectId, requirementId },
      select: { id: true },
    });
    const documentIds = resources.map((r) => r.id);
    const refs = await tx.attachmentReferences.findMany({
      where: {
        tenantId,
        projectId,
        documentType: 'requirement_resource',
        documentId: { in: documentIds },
      },
      select: { attachmentId: true },
    });
    const pending = await tx.attachments.findMany({
      where: {
        tenantId,
        projectId,
        intendedRequirementId: requirementId,
        purpose: { in: ['requirement_prd', 'requirement_prototype'] },
        status: { not: 'deleted' },
      },
      select: { id: true },
    });
    const ids = [
      ...new Set([...refs.map((r) => r.attachmentId), ...pending.map((f) => f.id)]),
    ].sort();
    await this.lockedMany(tx, tenantId, projectId, ids);
    await tx.attachmentReferences.deleteMany({
      where: {
        tenantId,
        projectId,
        documentType: 'requirement_resource',
        documentId: { in: documentIds },
      },
    });
    await this.orphanMany(tx, tenantId, projectId, ids);
    await tx.requirementPreviewTickets.deleteMany({
      where: { tenantId, projectId, requirementId },
    });
    await tx.requirementResources.deleteMany({ where: { tenantId, projectId, requirementId } });
  }

  /** Release immutable source-history file holds when their owning requirement is deleted. */
  async removeRequirementSourceSnapshotReferences(
    tx: Sql,
    actor: Actor,
    tenantId: string,
    projectId: string,
    snapshotIds: readonly string[],
  ) {
    if (!snapshotIds.length) return;
    await this.access.project(actor, tenantId, projectId, { tx, write: true });
    const refs = await tx.attachmentReferences.findMany({
      where: {
        tenantId,
        projectId,
        documentType: 'requirement_source_snapshot',
        documentId: { in: [...snapshotIds] },
      },
      select: { attachmentId: true },
    });
    const ids = [...new Set(refs.map((ref) => ref.attachmentId))].sort();
    await this.lockedMany(tx, tenantId, projectId, ids);
    await tx.attachmentReferences.deleteMany({
      where: {
        tenantId,
        projectId,
        documentType: 'requirement_source_snapshot',
        documentId: { in: [...snapshotIds] },
      },
    });
    await this.orphanMany(tx, tenantId, projectId, ids);
  }

  /** Parent deletion can remove many comments atomically without one query chain per comment. */
  async removeCommentDocumentReferences(
    tx: Sql,
    actor: Actor,
    tenantId: string,
    projectId: string,
    parentType: 'requirement' | 'task' | 'defect',
    parentId: string,
  ): Promise<void> {
    await this.access.project(actor, tenantId, projectId, { tx, write: true });
    const rows = z.array(z.object({ id: z.string() })).parse(
      await tx.$queryRaw`
        SELECT r.attachment_id AS id FROM attachment_references r JOIN comments c ON c.id=r.document_id AND c.tenant_id=r.tenant_id AND c.project_id=r.project_id
      WHERE r.tenant_id=${tenantId} AND r.project_id=${projectId} AND r.document_type='comment'
      AND c.document_type=${parentType} AND c.document_id=${parentId} AND c.deleted_at IS NULL ORDER BY r.attachment_id FOR SHARE`,
    );
    if (!rows.length) return;
    const ids = [...new Set(rows.map((row) => row.id))];
    await tx.$queryRaw`SELECT id FROM attachments WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
    await tx.$executeRaw`DELETE r FROM attachment_references r JOIN comments c ON c.id=r.document_id AND c.tenant_id=r.tenant_id AND c.project_id=r.project_id
      WHERE r.tenant_id=${tenantId} AND r.project_id=${projectId} AND r.document_type='comment'
      AND c.document_type=${parentType} AND c.document_id=${parentId} AND c.deleted_at IS NULL`;
    await this.orphanMany(tx, tenantId, projectId, ids);
  }

  async unlink(
    actor: Actor,
    tenantId: string,
    projectId: string,
    referenceId: string,
    version: number,
  ) {
    await this.db.$transaction(async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
      const ref = await tx.attachmentReferences.findFirst({
        where: { id: referenceId, tenantId, projectId },
      });
      if (!ref) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      const documentType = documentTypeSchema.safeParse(ref.documentType);
      if (!documentType.success) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      if (documentType.data === 'requirement_resource')
        throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
      const document: AttachmentDocument = {
        tenantId,
        projectId,
        documentType: documentType.data,
        documentId: ref.documentId,
      };
      const source = await attachmentDocument(tx, document, true);
      requireDocumentEdit(actor, document, source, scope);
      if (source.version !== version)
        throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
      if (ref.referenceType !== 'mount')
        throw new BusinessError(409, 'INLINE_REFERENCE_REQUIRES_DOCUMENT_EDIT');
      await this.locked(tx, tenantId, projectId, ref.attachmentId);
      const deleted = await tx.attachmentReferences.deleteMany({
        where: { id: referenceId, tenantId, projectId },
      });
      if (!deleted.count) throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
      const table = documentTable(document.documentType);
      await tx.$executeRaw`UPDATE ${table} SET version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=${document.documentId} AND tenant_id=${tenantId} AND project_id=${projectId}`;
      await this.orphanMany(tx, tenantId, projectId, [ref.attachmentId]);
      await writeAudit(tx, {
        tenantId,
        actorUserId: actor.userId,
        action: 'attachment.unlink',
        objectType: document.documentType,
        objectId: document.documentId,
        metadata: { attachmentId: ref.attachmentId },
      });
    });
  }

  /** Central JobsService owns claiming, cancellation and the final runToken CAS. */
  handlers() {
    const cleanup = (temporary: boolean) =>
      jobHandler({
        payload: jobPayload,
        execute: async ({ attachmentId }, { id: jobId, runToken, signal }) => {
          this.available();
          const candidate = await this.db.$transaction(async (tx) => {
            const [initial] = z
              .array(z.object({ tenantId: z.string(), projectId: z.string() }))
              .parse(
                await tx.$queryRaw`
            SELECT tenant_id AS tenantId,project_id AS projectId FROM attachments WHERE id=${attachmentId} FOR UPDATE`,
              );
            if (!initial) return null;
            const row = await this.locked(tx, initial.tenantId, initial.projectId, attachmentId);
            if (row.status === 'active' || (await this.referenced(tx, attachmentId))) return null;
            if (temporary && row.status === 'temp' && row.expiresAt && row.expiresAt > new Date())
              throw new BusinessError(409, 'TEMP_ATTACHMENT_PROTECTED');
            await tx.attachments.update({
              where: { id: attachmentId },
              data: { status: 'deleted', deletedAt: row.deletedAt ?? new Date() },
            });
            return row;
          });
          if (!candidate) return;
          if (candidate.prototypeBundle) {
            const bundle = prototypeBundleSchema.parse(candidate.prototypeBundle);
            for (const file of bundle.files) await this.storage.delete(file.key, signal);
          }
          await this.storage.delete(candidate.storageKey, signal);
          // Earlier probes cannot finalize an unfinished upload. Keep the original expiry job;
          // a late SDK success also reopens the delete job, even after an earlier absence.
          if (
            !candidate.uploadCompletedAt &&
            candidate.expiresAt &&
            candidate.expiresAt > new Date()
          ) {
            // A deliberately early probe must preserve the original deadline, without
            // exhausting its retry allowance before the delayed upload can settle.
            await this.db
              .$executeRaw`UPDATE jobs SET status='pending',run_at=${candidate.expiresAt},
            attempts=IF(attempts>0,attempts-1,0),locked_by=NULL,locked_at=NULL,
            run_token=NULL,lease_expires_at=NULL,last_error='UPLOAD_STILL_PENDING',updated_at=UTC_TIMESTAMP(3)
            WHERE id=${jobId} AND status='running' AND run_token=${runToken} AND lease_expires_at>UTC_TIMESTAMP(3)`;
            throw new BusinessError(409, 'UPLOAD_STILL_PENDING');
          }
          return async (tx: Sql) => {
            const row = await this.locked(
              tx,
              candidate.tenantId,
              candidate.projectId,
              attachmentId,
            );
            if (row.status !== 'deleted' || (await this.referenced(tx, attachmentId)))
              throw new BusinessError(409, 'CLEANUP_STATE_CHANGED');
            await tx.attachments.update({
              where: { id: attachmentId },
              data: { cleanedAt: new Date() },
            });
          };
        },
      });
    return { attachment_temp_cleanup: cleanup(true), attachment_delete_retry: cleanup(false) };
  }
}
