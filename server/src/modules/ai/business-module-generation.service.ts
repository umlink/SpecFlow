import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import type { Actor } from '../identity/actor.js';
import { BusinessModulesService } from '../requirements/business-modules.service.js';
import { RequirementResourcesService } from '../requirements/requirement-resources.service.js';
import type { ResourceScope } from '../requirements/requirement-resources.service.js';
import { moduleName } from '../requirements/dto/business-modules.dto.js';
import { AiService } from './ai.service.js';
import { modelMarkdown } from './ai-input.js';

export const moduleGenerationBody = z.strictObject({
  sourceVersion: z.number().int().nonnegative(),
});
const output = z.strictObject({ names: z.array(moduleName).max(100) });
export const moduleGenerationResponse = output.extend({
  requestId: z.uuid(),
  version: z.number().int().nonnegative(),
  sourceVersion: z.number().int().nonnegative(),
  prdVersion: z.number().int().nonnegative(),
});
@Injectable()
export class BusinessModuleGenerationService {
  constructor(
    private readonly db: PrismaService,
    private readonly modules: BusinessModulesService,
    private readonly resources: RequirementResourcesService,
    private readonly ai: AiService,
  ) {}
  async generate(
    actor: Actor,
    scope: ResourceScope,
    body: z.infer<typeof moduleGenerationBody>,
    key: string,
  ) {
    const facts = await this.db.$transaction(async (tx) => {
      const parent = await this.modules.parent(tx, actor, scope, true);
      if (parent.version !== body.sourceVersion) throw new BusinessError(409, 'SOURCE_CHANGED');
      const prds = await tx.requirementResources.findMany({
        where: { ...scope, category: 'prd', nodeType: 'file' },
        orderBy: { id: 'asc' },
        take: 11,
        select: { id: true },
      });
      if (prds.length > 10)
        throw new BusinessError(413, 'AI_INPUT_TOO_LARGE', '关联 PRD 超过 10 份，请先整理资料。');
      const existing = await tx.requirementBusinessModules.findMany({
        where: scope,
        select: { name: true },
      });
      return { parent, prds, existing };
    });
    const documents = [];
    for (const prd of facts.prds) {
      const text = await this.resources.text(
        actor,
        scope,
        prd.id,
        'prd',
        AbortSignal.timeout(30000),
      );
      documents.push({ id: prd.id, markdown: modelMarkdown(text.markdown) });
      if (Buffer.byteLength(JSON.stringify(documents)) > 1024 * 1024)
        throw new BusinessError(413, 'AI_INPUT_TOO_LARGE');
    }
    const result = await this.ai.generate(actor, scope.tenantId, {
      feature: 'requirement_analysis',
      projectId: scope.projectId,
      sourceRequirementId: scope.requirementId,
      sourceVersion: body.sourceVersion,
      key,
      params: {
        sourceRequirementId: scope.requirementId,
        sourceVersion: body.sourceVersion,
        sourceSnapshot: {
          mode: 'business_modules',
          prdVersion: facts.parent.prdVersion,
          modulesVersion: facts.parent.businessModulesVersion,
        },
      },
      variables: {
        requirement: JSON.stringify({
          title: facts.parent.title,
          descriptionMd: modelMarkdown(facts.parent.descriptionMd),
          acceptanceCriteriaMd: modelMarkdown(facts.parent.acceptanceCriteriaMd),
        }),
        documents: JSON.stringify(documents),
        project: '[未采用]',
        linked_tasks: '[未采用]',
        current_drafts: JSON.stringify(facts.existing),
        history: '[]',
        question:
          '依据需求和 PRD 提取业务模块名称列表，用于测试用例分类。模块体现业务能力，不按前端/后端/数据库划分，不生成实现任务。不扩展业务范围；相同模块只保留一次。仅返回 JSON {"names":["模块名称"]}。',
      },
      outputSchema: output,
      outputInstructions:
        'Return only JSON {"names":["business module name"]}, each name 1-100 characters, at most 100 names. Ground names in the provided requirement and PRDs; no invented functionality, no tools or writes.',
      validateSource: async (tx) => {
        const current = await this.modules.parent(tx, actor, scope, true);
        if (
          current.version !== body.sourceVersion ||
          current.prdVersion !== facts.parent.prdVersion ||
          current.businessModulesVersion !== facts.parent.businessModulesVersion
        )
          throw new BusinessError(409, 'SOURCE_CHANGED');
      },
    });
    if (result.replayed)
      throw new BusinessError(
        409,
        result.status === 'processing' ? 'STATE_CONFLICT' : 'TEMPORARY_RESULT_UNAVAILABLE',
        '请核对当前需求后重新生成。',
      );
    return {
      requestId: result.requestId,
      version: facts.parent.businessModulesVersion,
      sourceVersion: body.sourceVersion,
      prdVersion: facts.parent.prdVersion,
      names: [...new Set(result.result.names)],
    };
  }
}
