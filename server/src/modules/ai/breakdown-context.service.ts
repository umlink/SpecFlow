import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { requestHash } from '../../common/utils/idempotency.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { RequirementResourcesService } from '../requirements/requirement-resources.service.js';
import type { ResourceScope } from '../requirements/requirement-resources.service.js';
import { selectedPrd, breakdownSource, breakdownOutput } from './dto/breakdown.dto.js';
import type { breakdownMessage } from './dto/breakdown.dto.js';
import { modelMarkdown } from './ai-input.js';
import { prototypeSemantics } from './prototype-semantics.js';

const counter = z.union([z.number(), z.bigint()]).transform(Number);
const linkedTask = z.object({
  id: z.string(),
  code: z.string(),
  title: z.string(),
  descriptionMd: z.string().nullable(),
  status: z.string(),
  priority: z.string(),
  version: counter,
  estimateHours: z.string().nullable(),
});
export const breakdownSnapshot = z.object({
  contextHash: z.string().length(64),
  selectedPrds: z.array(selectedPrd).max(50),
});
export const contextOptions = {
  includeLinkedTasks: true,
  includePrototypes: true,
  discussion: false,
};
type ContextOptions = {
  includeLinkedTasks: boolean;
  includePrototypes: boolean;
  discussion?: boolean;
  readOnly?: boolean;
};
const normalizedTitle = (title: string) => title.normalize('NFKC').trim().toLocaleLowerCase();

@Injectable()
export class BreakdownContextService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly resources: RequirementResourcesService,
  ) {}

  async capture(
    tx: Prisma.TransactionClient,
    actor: Actor,
    scope: ResourceScope,
    sourceVersion: number,
    selected: z.infer<typeof selectedPrd>[],
    options: ContextOptions = contextOptions,
  ) {
    await this.access.project(actor, scope.tenantId, scope.projectId, {
      tx,
      write: !options.readOnly,
    });
    const parent = await this.resources.parent(tx, actor, scope);
    if (parent.version !== sourceVersion) throw new BusinessError(409, 'SOURCE_CHANGED');
    const requirement = await tx.requirements.findFirstOrThrow({
      where: { tenantId: scope.tenantId, projectId: scope.projectId, id: scope.requirementId },
      select: { status: true, priority: true },
    });
    if (!options.discussion && requirement.status === 'cancelled')
      throw new BusinessError(409, 'STATE_CONFLICT');
    const project = await tx.projects.findFirstOrThrow({
      where: { id: scope.projectId, tenantId: scope.tenantId },
      select: { name: true, description: true, version: true },
    });
    const ids = selected.map((s) => s.resourceId);
    if (new Set(ids).size !== ids.length) throw new BusinessError(400, 'FIELD_VALIDATION');
    const nodes = await tx.requirementResources.findMany({
      where: {
        ...scope,
        nodeType: 'file',
        OR: [
          ...(options.includePrototypes ? [{ category: 'prototype' }] : []),
          { category: 'prd', id: { in: ids } },
        ],
      },
      orderBy: { id: 'asc' },
    });
    if (
      selected.some(
        (s) =>
          !nodes.some(
            (n) =>
              n.category === 'prd' &&
              n.id === s.resourceId &&
              n.contentRevision === s.contentRevision,
          ),
      )
    )
      throw new BusinessError(409, 'SOURCE_CHANGED');
    const tasks = options.includeLinkedTasks
      ? z.array(linkedTask).parse(
          await tx.$queryRaw`
      SELECT /*+ MAX_EXECUTION_TIME(2000) */ id,code,title,description_md AS descriptionMd,status,priority,version,CAST(estimate_hours AS CHAR) AS estimateHours
      FROM tasks WHERE tenant_id=${scope.tenantId} AND project_id=${scope.projectId} AND requirement_id=${scope.requirementId} ORDER BY id LIMIT 1001`,
        )
      : [];
    if (tasks.length > 1000) throw new BusinessError(400, 'AI_INPUT_TOO_LARGE');
    const contextHash = requestHash({
      parent: {
        version: parent.version,
        title: parent.title,
        descriptionMd: parent.descriptionMd,
        acceptanceCriteriaMd: parent.acceptanceCriteriaMd,
      },
      requirement,
      project,
      nodes: nodes.map((n) => ({
        id: n.id,
        name: n.name,
        category: n.category,
        contentRevision: n.contentRevision,
        attachmentId: n.attachmentId,
      })),
      tasks,
    });
    return { parent, requirement, project, nodes, tasks, contextHash };
  }
  async validate(
    tx: Prisma.TransactionClient,
    actor: Actor,
    scope: ResourceScope,
    version: number,
    snapshot: z.infer<typeof breakdownSnapshot>,
  ) {
    const current = await this.capture(tx, actor, scope, version, snapshot.selectedPrds);
    if (current.contextHash !== snapshot.contextHash)
      throw new BusinessError(409, 'SOURCE_CHANGED');
    return current;
  }
  async build(
    actor: Actor,
    scope: ResourceScope,
    version: number,
    selected: z.infer<typeof selectedPrd>[],
    messages: z.infer<typeof breakdownMessage>[] = [],
    options: ContextOptions = contextOptions,
  ) {
    const selectedPrds = [...selected].sort((a, b) => a.resourceId.localeCompare(b.resourceId));
    const seed = await this.db.$transaction((tx) =>
      this.capture(tx, actor, scope, version, selectedPrds, options),
    );
    // The latest message is the current question; earlier turns are reference-only context.
    const question = modelMarkdown(messages.at(-1)?.contentMd ?? '');
    const history = messages.slice(0, -1).map((message) => ({
      role: message.role,
      content: modelMarkdown(message.contentMd),
      ...(message.drafts?.length
        ? {
            drafts: message.drafts.map((draft) => ({
              ...draft,
              descriptionMd: modelMarkdown(draft.descriptionMd ?? null),
            })),
          }
        : {}),
    }));
    const sources: z.infer<typeof breakdownSource>[] = [
      {
        sourceId: 'brief',
        name: '需求简要说明',
        category: 'brief',
        resourceId: null,
        contentRevision: version,
      },
    ];
    const documents: Array<{ sourceId: string; name: string; category: string; content: string }> =
      [];
    const variables: Record<string, string> = {
      requirement: JSON.stringify({
        sourceId: 'brief',
        title: seed.parent.title,
        descriptionMd: modelMarkdown(seed.parent.descriptionMd),
        acceptanceCriteriaMd: modelMarkdown(seed.parent.acceptanceCriteriaMd),
        priority: seed.requirement.priority,
      }),
      project: JSON.stringify({
        ...seed.project,
        description: modelMarkdown(seed.project.description),
      }),
      linked_tasks: JSON.stringify(
        seed.tasks.map((t) => ({ ...t, descriptionMd: modelMarkdown(t.descriptionMd) })),
      ),
      history: JSON.stringify(history),
      question,
    };
    let bytes = Buffer.byteLength(JSON.stringify(variables), 'utf8');
    if (bytes > 512 * 1024) throw new BusinessError(400, 'AI_INPUT_TOO_LARGE');
    const prdTexts = new Map<string, Awaited<ReturnType<RequirementResourcesService['text']>>>();
    const signal = AbortSignal.timeout(30000);
    for (const node of seed.nodes) {
      const category = node.category === 'prd' ? 'prd' : 'prototype';
      const text = await this.resources.text(actor, scope, node.id, category, signal);
      if (text.contentRevision !== node.contentRevision)
        throw new BusinessError(409, 'SOURCE_CHANGED');
      if (category === 'prd') prdTexts.set(node.id, text);
      let content: string;
      try {
        content =
          category === 'prd' ? modelMarkdown(text.markdown) : prototypeSemantics(text.markdown);
      } catch {
        throw new BusinessError(400, 'AI_INPUT_TOO_LARGE', '交互稿结构过于复杂，请简化后重试。');
      }
      bytes += Buffer.byteLength(content, 'utf8');
      if (bytes > 512 * 1024) throw new BusinessError(400, 'AI_INPUT_TOO_LARGE');
      documents.push({ sourceId: node.id, name: node.name, category, content });
      sources.push({
        sourceId: node.id,
        name: node.name,
        category,
        resourceId: node.id,
        contentRevision: node.contentRevision,
      });
    }
    if (bytes > 512 * 1024) throw new BusinessError(400, 'AI_INPUT_TOO_LARGE');
    variables.documents = JSON.stringify({
      prdSelection: selectedPrds.length ? '仅选定PRD' : '未参考PRD',
      prototypeMode: '仅静态HTML结构；脚本、图片、CSS布局及动态交互未分析',
      items: documents,
    });
    return {
      ...seed,
      prdTexts,
      variables,
      sources,
      snapshot: { contextHash: seed.contextHash, selectedPrds },
    };
  }
  validateOutput(
    result: z.infer<typeof breakdownOutput>,
    sources: z.infer<typeof breakdownSource>[],
    tasks: z.infer<typeof linkedTask>[],
  ) {
    const taskIds = new Map(tasks.map((t) => [t.id, t]));
    const sourceIds = new Set(sources.map((s) => s.sourceId));
    // A conversational turn may only ask a clarifying question, so an empty
    // assessment is valid; every assessment item that is present still needs
    // valid sources and task references.
    for (const item of result.assessment) {
      if (
        item.sourceIds.some((id) => !sourceIds.has(id)) ||
        item.taskIds.some((id) => !taskIds.has(id)) ||
        (item.coverage === 'covered' &&
          !item.taskIds.some((id) => taskIds.get(id)?.status !== 'cancelled'))
      )
        throw new BusinessError(502, 'AI_OUTPUT_INVALID');
    }
    const activeTitles = new Set(
      tasks.filter((t) => t.status !== 'cancelled').map((t) => normalizedTitle(t.title)),
    );
    const proposed = new Set<string>();
    for (const draft of result.drafts) {
      if (draft.sourceIds.some((id) => !sourceIds.has(id)))
        throw new BusinessError(502, 'AI_OUTPUT_INVALID');
      const title = normalizedTitle(draft.title);
      if (activeTitles.has(title) || proposed.has(title))
        throw new BusinessError(502, 'AI_OUTPUT_INVALID');
      proposed.add(title);
    }
  }
}
