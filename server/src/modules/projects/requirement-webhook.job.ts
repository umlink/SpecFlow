import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { newId } from '../../common/utils/id.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { jobHandler } from '../jobs/job-handler.js';
import { JobsScheduler } from '../jobs/jobs.scheduler.js';
import type {
  RequirementChangeInput,
  RequirementChangeScope,
} from '../requirements/requirement-changes.service.js';
import { ProjectWebhookClient } from './project-webhook-client.js';

const category = z.enum([
  '需求描述',
  '验收标准',
  '已确认规则',
  'PRD',
  '交互稿',
  '需求取消',
  '需求重开',
]);
const payloadSchema = z.strictObject({
  tenantId: z.uuid(),
  projectId: z.uuid(),
  requirementId: z.uuid(),
  version: z.number().int().positive(),
  firstRevision: z.number().int().positive(),
  lastRevision: z.number().int().positive(),
  categories: z.array(category).nonempty(),
  changedAt: z.iso.datetime(),
});

export function notificationCategories(status: string, input: RequirementChangeInput) {
  const labels = new Set<z.infer<typeof category>>();
  if (input.lifecycle === 'reopen') labels.add('需求重开');
  if (input.lifecycle === 'cancel' && input.previousStatus !== 'draft') labels.add('需求取消');
  if (status === 'draft' || status === 'cancelled') return [...labels];
  if (input.sourceKind === 'prd') labels.add('PRD');
  if (input.sourceKind === 'prototype') labels.add('交互稿');
  if (input.sourceKind === 'requirement') {
    for (const field of input.changedFields) {
      if (field === 'descriptionMd') labels.add('需求描述');
      if (field === 'acceptanceCriteriaMd') labels.add('验收标准');
      if (field.startsWith('确认待明确项：')) labels.add('已确认规则');
    }
  }
  return [...labels];
}

const pendingSchema = z.object({
  id: z.string(),
  status: z.string(),
  createdAt: z.date(),
  runAt: z.date(),
  data: z.string(),
});
const minute = 60_000;

// The caller owns the requirement lock. Lock the pending job against concurrent worker claims.
// One pending slot per requirement/configuration, with a fixed maximum delay from its first edit.
export async function queueRequirementWebhook(
  tx: Prisma.TransactionClient,
  scope: RequirementChangeScope,
  status: string,
  revision: number,
  input: RequirementChangeInput,
) {
  const categories = notificationCategories(status, input);
  if (!categories.length) return;
  const [config] = z.array(z.object({ version: z.coerce.number().int(), now: z.date() })).parse(
    await tx.$queryRaw`SELECT version, UTC_TIMESTAMP(3) AS now FROM project_webhooks
      WHERE tenant_id=${scope.tenantId} AND project_id=${scope.projectId} AND enabled=1 FOR SHARE`,
  );
  if (!config) return;
  const { version, now } = config;
  const dedupeKey = `requirement_webhook:${scope.requirementId}:${version}`;
  const [job] = z.array(pendingSchema).parse(
    await tx.$queryRaw`
    SELECT id, status, created_at AS createdAt, run_at AS runAt, CAST(payload_json AS CHAR CHARACTER SET utf8mb4) AS data
    FROM jobs WHERE dedupe_key=${dedupeKey} FOR UPDATE`,
  );
  const next = now.getTime() + 5 * minute;
  const payload = {
    tenantId: scope.tenantId,
    projectId: scope.projectId,
    requirementId: scope.requirementId,
    version,
    firstRevision: revision,
    lastRevision: revision,
    categories,
    changedAt: now.toISOString(),
  };
  if (job && job.status === 'pending' && job.runAt > now) {
    const previous = payloadSchema.parse(JSON.parse(job.data));
    const runAt = new Date(Math.min(next, job.createdAt.getTime() + 15 * minute));
    await tx.jobs.update({
      where: { id: job.id },
      data: {
        runAt,
        payloadJson: {
          ...payload,
          firstRevision: previous.firstRevision,
          categories: [...new Set([...previous.categories, ...categories])],
        },
      },
    });
    return;
  }
  if (job) await tx.jobs.update({ where: { id: job.id }, data: { dedupeKey: null } });
  // Even a lost lease must never cause another POST after an ambiguous provider response.
  await tx.jobs.create({
    data: {
      id: newId(),
      type: 'requirement_webhook',
      payloadJson: payload,
      status: 'pending',
      maxAttempts: 1,
      runAt: new Date(next),
      createdAt: now,
      dedupeKey,
    },
  });
}

const destination = z.object({
  encryptedUrl: z.string(),
  code: z.string(),
  projectKey: z.string(),
  timezone: z.string(),
});

@Injectable()
export class RequirementWebhookJob implements OnModuleInit {
  constructor(
    private readonly db: PrismaService,
    private readonly scheduler: JobsScheduler,
    private readonly config: ConfigService,
    private readonly client: ProjectWebhookClient,
  ) {}

  onModuleInit() {
    this.scheduler.register('requirement_webhook', this.handler());
  }

  handler() {
    return jobHandler({
      payload: payloadSchema,
      execute: async (payload, { id, signal }) => {
        const { tenantId, projectId, requirementId, version } = payload;
        const [row] = z.array(destination).parse(
          await this.db.$queryRaw`
          SELECT w.encrypted_url AS encryptedUrl, r.code, p.\`key\` AS projectKey,
                 COALESCE(s.timezone, 'Asia/Shanghai') AS timezone
          FROM project_webhooks w
          JOIN tenants t ON t.id=w.tenant_id AND t.status='active'
          JOIN projects p ON p.tenant_id=t.id AND p.id=w.project_id AND p.status='active'
          JOIN requirements r ON r.tenant_id=t.id AND r.project_id=p.id AND r.id=${requirementId}
          LEFT JOIN tenant_settings s ON s.tenant_id=t.id
          WHERE w.tenant_id=${tenantId} AND w.project_id=${projectId} AND w.version=${version} AND w.enabled=1`,
        );
        if (!row) return;
        const origin = this.config.getOrThrow<string>('APP_ORIGIN');
        const time = new Date(payload.changedAt).toLocaleString('zh-CN', {
          timeZone: row.timezone,
          hour12: false,
        });
        const message = [
          'SpecFlow · 需求变更通知',
          '项目 ' + row.projectKey + ' · ' + row.code,
          '变更内容：' + payload.categories.join('、'),
          '最近变更：' + time + ' (' + row.timezone + ')',
          origin +
            '/organizations/' +
            tenantId +
            '/projects/' +
            projectId +
            '/requirements/' +
            requirementId,
        ].join('\n');
        signal.throwIfAborted();
        // Commit before the external call. A lost response or worker leaves this attempt unknown.
        const started = await this.db.$executeRaw`
          UPDATE project_webhooks w
          JOIN tenants t ON t.id=w.tenant_id AND t.status='active'
          JOIN projects p ON p.tenant_id=t.id AND p.id=w.project_id AND p.status='active'
          JOIN requirements r ON r.tenant_id=t.id AND r.project_id=p.id AND r.id=${requirementId}
          SET w.last_delivery='unknown', w.last_delivery_at=UTC_TIMESTAMP(3), w.last_delivery_job_id=${id}
          WHERE w.tenant_id=${tenantId} AND w.project_id=${projectId} AND w.version=${version} AND w.enabled=1
            AND (w.last_delivery_job_id IS NULL OR w.last_delivery_job_id<>${id})`;
        if (!started) return;
        signal.throwIfAborted();
        const result = await this.client.send(
          this.client.decrypt(payload, row.encryptedUrl),
          message,
          signal,
        );
        return async (tx) => {
          await tx.projectWebhook.updateMany({
            where: { tenantId, projectId, version, lastDeliveryJobId: id },
            data: { lastDelivery: result },
          });
        };
      },
    });
  }
}
