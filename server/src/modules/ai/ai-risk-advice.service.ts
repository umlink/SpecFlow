import { aiStreamResponse } from './ai-stream-response.js';
import { jsonPrefix } from './json-prefix.js';
import type { AiGenerationStream } from './ai.service.js';
import { riskAdviceStreamEvent, riskAdvicePreviewSchema } from './dto/generation-stream.dto.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { HttpException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { BusinessError } from '../../common/errors/business-error.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { InsightsService } from '../insights/insights.service.js';
import { AiService } from './ai.service.js';
import { modelMarkdown } from './ai-input.js';
import { riskAdviceOutput } from './dto/risk-advice.dto.js';
import type { riskAdviceBody } from './dto/risk-advice.dto.js';
import { taskExecutionStatusValues } from '../work-items/work-item-status.js';

@Injectable()
export class AiRiskAdviceService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly insights: InsightsService,
    private readonly ai: AiService,
  ) {}
  async generate(
    actor: Actor,
    tenantId: string,
    projectId: string,
    body: z.infer<typeof riskAdviceBody>,
    key: string,
    stream?: AiGenerationStream,
  ) {
    if (typeof key !== 'string' || !/^[\x21-\x7e]{1,64}$/.test(key))
      throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
    const subjectId = body.subjectId ?? projectId;
    const facts = await runHeavyQuery(tenantId, () =>
      this.db.$transaction(async (tx) => {
        const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
        const settings = await tx.tenantSettings.findUniqueOrThrow({ where: { tenantId } });
        if (body.riskType === 'overtime' && !settings.allowTimeAggregationExternal)
          throw new BusinessError(
            409,
            'AI_TIME_EXTERNAL_DISABLED',
            'Actual time aggregation is not authorized for the model.',
          );
        const risk = await this.insights.riskBySubjectInTransaction(
          tx,
          tenantId,
          projectId,
          body.riskType,
          subjectId,
        );
        if (!risk.item)
          throw new BusinessError(
            409,
            'RISK_NOT_CURRENT',
            'Refresh the current rule risks before requesting advice.',
          );
        let subjectVersion: number | null = null;
        let summary: Prisma.InputJsonValue;
        if (risk.item.subject.type === 'task') {
          const task = await tx.tasks.findFirstOrThrow({
            where: { id: subjectId, tenantId, projectId },
            select: {
              title: true,
              descriptionMd: true,
              status: true,
              priority: true,
              estimateHours: true,
              dueDate: true,
              blockedReason: true,
              version: true,
            },
          });
          subjectVersion = task.version;
          summary = {
            title: task.title,
            descriptionMd: modelMarkdown(task.descriptionMd),
            status: task.status,
            priority: task.priority,
            estimateHours: task.estimateHours?.toFixed(2) ?? null,
            dueDate: task.dueDate?.toISOString().slice(0, 10) ?? null,
            blockedReason: task.blockedReason,
          };
        } else if (risk.item.subject.type === 'requirement') {
          const requirement = await tx.requirements.findFirstOrThrow({
            where: { id: subjectId, tenantId, projectId },
            select: {
              title: true,
              descriptionMd: true,
              status: true,
              priority: true,
              version: true,
            },
          });
          subjectVersion = requirement.version;
          summary = {
            title: requirement.title,
            descriptionMd: modelMarkdown(requirement.descriptionMd),
            status: requirement.status,
            priority: requirement.priority,
          };
        } else {
          const tasks = await tx.tasks.findMany({
            where: {
              tenantId,
              projectId,
              status: { in: [...taskExecutionStatusValues] },
              ...(risk.item.subject.type === 'user' ? { assigneeId: subjectId } : {}),
            },
            select: {
              title: true,
              status: true,
              priority: true,
              estimateHours: true,
              dueDate: true,
            },
            orderBy: [{ priority: 'asc' }, { id: 'asc' }],
            take: 1001,
          });
          if (tasks.length > 1000)
            throw new BusinessError(
              400,
              'AI_INPUT_TOO_LARGE',
              'Too many necessary task summaries for this risk.',
            );
          summary = tasks.map((task) => ({
            title: task.title,
            status: task.status,
            priority: task.priority,
            estimateHours: task.estimateHours?.toFixed(2) ?? null,
            dueDate: task.dueDate?.toISOString().slice(0, 10) ?? null,
          }));
        }
        const usesTime = body.riskType === 'overtime';
        return {
          risk,
          summary,
          usesTime,
          basedOn: {
            dataAsOf: risk.dataAsOf,
            requestedDataAsOf: body.dataAsOf,
            riskType: body.riskType,
            subjectId,
            subjectVersion,
            projectVersion: scope.project.version,
            settingsVersion: settings.version,
            timeAggregationSent: usesTime,
            refreshRecommended: true as const,
          },
        };
      }),
    );
    const result = await this.ai.generate(actor, tenantId, {
      feature: 'risk_advice',
      projectId,
      key,
      stream,
      params: { riskType: body.riskType, subjectId, dataAsOf: body.dataAsOf },
      variables: {
        risk: JSON.stringify(facts.risk.item),
        task_summary: JSON.stringify(facts.summary),
        thresholds: JSON.stringify(facts.risk.thresholds),
        project_deadline: facts.risk.projectDeadline ?? '[未设置]',
        time_summary: facts.usesTime
          ? JSON.stringify({
              actualHours: facts.risk.item?.actualHours ?? null,
              deviationHours: facts.risk.item?.deviationHours ?? null,
            })
          : '[本风险不外发实际工时聚合]',
      },
      usesTimeAggregation: facts.usesTime,
      outputSchema: riskAdviceOutput,
      outputInstructions:
        'Return only JSON {"riskExplanation":"known impact and urgency","priority":"P0|P1|P2|P3","actions":["reversible suggested action"],"schedulingBasis":"known estimates/deadlines and missing data","questions":["information requiring confirmation"]}. Do not execute tools or change fields. Do not deny or rewrite the deterministic risk match. No invented capacity or exact delivery promises.',
    });
    if (!result.replayed)
      return {
        requestId: result.requestId,
        status: 'success' as const,
        advice: result.result,
        basedOn: facts.basedOn,
      };
    if (result.status === 'processing')
      return { requestId: result.requestId, status: 'processing' as const };
    const code =
      result.status === 'success'
        ? 'TEMPORARY_RESULT_UNAVAILABLE'
        : (result.errorCode ?? 'AI_REQUEST_INVALIDATED');
    throw new HttpException(
      {
        code,
        aiRequestId: result.requestId,
        detail: 'Temporary advice is not retained; start a new operation after refreshing facts.',
      },
      result.status === 'failed' ? (code === 'AI_TIMEOUT' ? 504 : 502) : 409,
    );
  }
  async stream(
    actor: Actor,
    tenantId: string,
    projectId: string,
    body: z.infer<typeof riskAdviceBody>,
    key: string,
  ) {
    await this.db.$transaction((tx) =>
      this.access.project(actor, tenantId, projectId, { tx, write: true }),
    );
    return aiStreamResponse(
      riskAdviceStreamEvent,
      (stream) => this.generate(actor, tenantId, projectId, body, key, stream),
      (content) => {
        const parsed = riskAdvicePreviewSchema.safeParse(jsonPrefix(content.slice(0, 60000)));
        return parsed.success ? { type: 'preview', progress: parsed.data } : null;
      },
    );
  }
  cancel(actor: Actor, tenantId: string, projectId: string, requestId: string) {
    return this.ai.cancel(actor, tenantId, projectId, requestId, 'risk_advice');
  }
  request(
    actor: Actor,
    tenantId: string,
    projectId: string,
    lookup: { id?: string; key?: string },
  ) {
    return this.ai.request(actor, tenantId, projectId, { ...lookup, feature: 'risk_advice' });
  }
}
