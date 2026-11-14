import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { prototypeSemantics } from '../ai/prototype-semantics.js';
import { AiSettingsService } from '../ai/ai-settings.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import {
  RequirementResourcesService,
  type ResourceScope,
} from '../requirements/requirement-resources.service.js';
import { RequirementChangesService } from '../requirements/requirement-changes.service.js';
import { modelMarkdown } from '../ai/ai-input.js';

const bytesLimit = 1024 * 1024;
const requirementContent = z.object({
  title: z.string(),
  descriptionMd: z.string().nullable(),
  acceptanceCriteriaMd: z.string().nullable(),
});
const source = z.object({
  id: z.string(),
  kind: z.enum(['prd', 'prototype']),
  name: z.string(),
  content: z.string(),
});
const caseRow = z.object({
  id: z.string(),
  code: z.string(),
  version: z.number().int().nonnegative().optional(),
  title: z.string(),
  businessModuleId: z.string().nullable(),
  state: z.string(),
  priority: z.string(),
  method: z.string(),
  preconditionMd: z.string().nullable(),
  applicabilityMd: z.string().nullable(),
  stepsJson: z.json(),
  sourceRefsJson: z.json(),
});
/** Persist the exact analysis context inside the existing AI request JSON. */
export const testingAiCaptureSchema = z.object({
  sourceSnapshotId: z.string().nullable(),
  contentChangeRevision: z.number().int().nonnegative(),
  requirement: requirementContent.extend({ id: z.string() }),
  project: z.object({ name: z.string(), description: z.string().nullable() }),
  modules: z.array(z.object({ id: z.string(), name: z.string() })),
  cases: z.array(caseRow),
  documents: z.array(source),
  historicalDocuments: z.array(source),
  historicalRequirement: requirementContent.nullable(),
  changeSummary: z.string().nullable(),
  warnings: z.array(z.string()),
});
export type TestingAiSource = z.infer<typeof source>;
export type TestingAiCapture = z.infer<typeof testingAiCaptureSchema>;

function assertBudget(
  value: unknown,
  detail = '需求资料及用例超过本次 AI 输入预算，请缩小资料内容。',
) {
  if (Buffer.byteLength(JSON.stringify(value), 'utf8') > bytesLimit)
    throw new BusinessError(400, 'AI_INPUT_TOO_LARGE', detail);
}
/** A changed table header simply falls back to the complete description. */
function changeTable(markdown: string | null): string | null {
  const lines = markdown?.trimStart().split(/\r?\n/) ?? [];
  const headers = lines[0]
    ?.split('|')
    .map((part) => part.trim())
    .filter(Boolean);
  if (!headers || headers.join('|') !== '时间|版本号|变更人|变更内容说明') return null;
  const end = lines.findIndex((line) => !line.includes('|'));
  return lines.slice(0, end < 0 ? lines.length : end).join('\n');
}
function notice(value: Awaited<ReturnType<RequirementChangesService['context']>>['changeNotice']) {
  return value
    ? {
        revision: value.toRevision,
        changes: value.changes.map((item) => ({
          sourceKind: item.sourceKind,
          sourceName: item.sourceName,
          action: item.action,
          changedFields: item.changedFields,
          createdAt: item.createdAt,
        })),
      }
    : null;
}

@Injectable()
export class TestingAiContextService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly resources: RequirementResourcesService,
    private readonly changes: RequirementChangesService,
    private readonly settings: AiSettingsService,
  ) {}

  async overview(actor: Actor, scope: ResourceScope) {
    const changeContext = await this.changes.context(actor, scope);
    const availability = await this.settings.availability(actor, scope.tenantId);
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, scope.tenantId, scope.projectId, { tx });
      const requirement = await tx.requirements.findFirst({
        where: { id: scope.requirementId, tenantId: scope.tenantId, projectId: scope.projectId },
        select: { id: true },
      });
      if (!requirement) throw new BusinessError(404, 'NOT_FOUND');
      const [moduleCount, caseCount] = await Promise.all([
        tx.requirementBusinessModules.count({ where: scope }),
        tx.testCases.count({ where: scope }),
      ]);
      const available = (feature: string) =>
        availability.features.some((item) => item.feature === feature && item.available);
      return {
        hasCases: caseCount > 0,
        hasBusinessModules: moduleCount > 0,
        latestChangeRevision: changeContext.latestChangeRevision,
        changeNotice: notice(changeContext.changeNotice),
        capabilities: {
          initial: available('test_case_generation'),
          impactAnalysis: available('test_case_impact_analysis'),
          incremental: available('test_case_increment_generation'),
        },
      };
    });
  }

  async capture(
    actor: Actor,
    scope: ResourceScope,
    snapshotId?: string | null,
  ): Promise<TestingAiCapture> {
    const seed = await this.db.$transaction(
      async (tx) => {
        await this.resources.parent(tx, actor, scope, true);
        const requirement = await tx.requirements.findFirst({
          where: { id: scope.requirementId, tenantId: scope.tenantId, projectId: scope.projectId },
          select: {
            id: true,
            title: true,
            descriptionMd: true,
            acceptanceCriteriaMd: true,
            status: true,
            contentChangeRevision: true,
            currentSourceSnapshotId: true,
            lastTestGenerationSnapshotId: true,
          },
        });
        if (!requirement) throw new BusinessError(404, 'NOT_FOUND');
        if (requirement.status === 'cancelled') throw new BusinessError(409, 'STATE_CONFLICT');
        const selectedSnapshotId =
          snapshotId ??
          requirement.currentSourceSnapshotId ??
          (await this.changes.initialize(tx, actor, scope));
        const [project, modules, nodes] = await Promise.all([
          tx.projects.findFirstOrThrow({
            where: { id: scope.projectId, tenantId: scope.tenantId },
            select: { name: true, description: true },
          }),
          tx.requirementBusinessModules.findMany({
            where: scope,
            select: { id: true, name: true },
            orderBy: { id: 'asc' },
          }),
          tx.requirementResources.findMany({
            where: { ...scope, nodeType: 'file', category: { in: ['prd', 'prototype'] } },
            select: { id: true, name: true, category: true, attachmentId: true },
            orderBy: { id: 'asc' },
          }),
        ]);
        const cases: TestingAiCapture['cases'] = [];
        let cursor: string | undefined;
        for (;;) {
          const rows = await tx.testCases.findMany({
            where: { ...scope, ...(cursor ? { id: { gt: cursor } } : {}) },
            orderBy: { id: 'asc' },
            take: 100,
            select: {
              id: true,
              code: true,
              version: true,
              title: true,
              businessModuleId: true,
              state: true,
              priority: true,
              method: true,
              preconditionMd: true,
              applicabilityMd: true,
              stepsJson: true,
              sourceRefsJson: true,
            },
          });
          for (const row of rows) {
            const summary =
              row.state === 'retired'
                ? {
                    ...row,
                    preconditionMd: null,
                    applicabilityMd: null,
                    stepsJson: [],
                    sourceRefsJson: [],
                  }
                : row;
            cases.push(caseRow.parse(summary));
            assertBudget(
              { project, requirement, modules, cases },
              `已有用例输入超过预算，未处理范围从 ${row.code} 起；本次未调用模型。`,
            );
          }
          if (rows.length < 100) break;
          cursor = rows.at(-1)?.id;
          if (!cursor) break;
        }
        return { requirement, selectedSnapshotId, project, modules, cases, nodes };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15000 },
    );

    const signal = AbortSignal.timeout(30000);
    const frozen = await this.changes.resolveSnapshotSources(
      actor,
      scope,
      signal,
      seed.selectedSnapshotId,
    );
    const warnings = frozen.missing.map((item) => `${item.name} 已缺失，未纳入本次分析。`);
    let currentRequirement = requirementContent.parse(seed.requirement);
    let revision = seed.requirement.contentChangeRevision;
    const documents: TestingAiSource[] = [];
    if (!frozen.legacy && frozen.requirement && frozen.contentChangeRevision !== undefined) {
      currentRequirement = requirementContent.parse(frozen.requirement);
      revision = frozen.contentChangeRevision;
      for (const item of frozen.documents)
        documents.push({
          id: item.id,
          kind: item.kind,
          name: item.name,
          content: modelMarkdown(item.text),
        });
    } else {
      warnings.push('历史来源快照格式不完整，已按当前可用资料分析。');
      for (const node of seed.nodes) {
        const kind = node.category === 'prototype' ? 'prototype' : 'prd';
        if (node.attachmentId) {
          const file = await this.db.attachments.findFirst({
            where: { id: node.attachmentId, tenantId: scope.tenantId, projectId: scope.projectId },
            select: { mimeType: true },
          });
          if (
            file &&
            !(kind === 'prototype'
              ? file.mimeType === 'text/html'
              : file.mimeType.startsWith('text/') ||
                ['application/json', 'application/xml', 'application/yaml'].includes(file.mimeType))
          )
            throw new BusinessError(
              400,
              'INVALID_FILE_TYPE',
              `${node.name} 无法按 UTF-8 ${kind === 'prototype' ? 'HTML' : '文本'}解析。`,
            );
        }
        try {
          const text = await this.resources.text(actor, scope, node.id, kind, signal);
          documents.push({
            id: node.id,
            kind,
            name: node.name,
            content:
              kind === 'prototype'
                ? prototypeSemantics(text.markdown)
                : modelMarkdown(text.markdown),
          });
          assertBudget({ ...seed, documents });
        } catch (error) {
          if (!(error instanceof BusinessError) || error.getStatus() !== 404) throw error;
          await this.db.$transaction((tx) => this.resources.parent(tx, actor, scope));
          warnings.push(`${node.name} 已缺失，未纳入本次分析。`);
        }
      }
    }
    const historicalDocuments: TestingAiSource[] = [];
    let historicalRequirement: TestingAiCapture['historicalRequirement'] = null;
    const previousId = seed.requirement.lastTestGenerationSnapshotId;
    if (previousId && previousId !== seed.selectedSnapshotId) {
      const previous = await this.changes.resolveSnapshotSources(actor, scope, signal, previousId);
      warnings.push(
        ...previous.missing.map((item) => `历史资料 ${item.name} 已缺失，无法比较该内容。`),
      );
      if (!previous.legacy && previous.requirement) {
        historicalRequirement = requirementContent.parse(previous.requirement);
        for (const item of previous.documents)
          historicalDocuments.push({
            id: item.id,
            kind: item.kind,
            name: item.name,
            content: modelMarkdown(item.text),
          });
      } else warnings.push('历史资料不完整，无法完成缺失部分的新旧比较。');
    } else if (previousId) historicalRequirement = currentRequirement;
    else if (seed.cases.length)
      warnings.push('没有已采纳 AI 建议的历史来源，按当前资料和实际用例审查。');
    const result = testingAiCaptureSchema.parse({
      sourceSnapshotId: seed.selectedSnapshotId,
      contentChangeRevision: revision,
      requirement: { id: seed.requirement.id, ...currentRequirement },
      project: seed.project,
      modules: seed.modules,
      cases: seed.cases,
      documents,
      historicalDocuments,
      historicalRequirement,
      changeSummary: changeTable(currentRequirement.descriptionMd),
      warnings,
    });
    assertBudget(result);
    // Read authorization again after external reads; source versions are deliberately not compared.
    await this.db.$transaction((tx) => this.resources.parent(tx, actor, scope, true));
    return result;
  }

  async markRead(actor: Actor, scope: ResourceScope, revision: number) {
    const value = await this.changes.markRead(actor, scope, revision);
    return {
      latestChangeRevision: value.latestChangeRevision,
      changeNotice: notice(value.changeNotice),
    };
  }
}
