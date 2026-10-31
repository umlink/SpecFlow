import { aiStreamResponse } from './ai-stream-response.js';
import { jsonPrefix } from './json-prefix.js';
import type { AiGenerationStream } from './ai.service.js';
import { reportStreamEvent, reportPreviewSchema } from './dto/generation-stream.dto.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { HttpException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { requestHash } from '../../common/utils/idempotency.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { ReportsService } from '../reports/reports.service.js';
import type { ReportStats } from '../reports/reports.service.js';
import { reportNarrativeSchema } from '../reports/dto/reports.dto.js';
import type { reportGenerateBody } from '../reports/dto/reports.dto.js';
import { AiService } from './ai.service.js';
import type { AiRequestView } from './ai.service.js';
import { modelMarkdown } from './ai-input.js';
const escape = (value: string) =>
  value.replace(/[\\`*_{}[\]()#+.!|>]/g, '\\$&').replace(/[\r\n]+/g, ' ');
function content(
  stats: ReportStats,
  narrative: z.infer<typeof reportNarrativeSchema>,
  projectName: string,
): string {
  const t = stats.progress.tasks,
    r = stats.progress.requirements,
    h = stats.time;
  return `# ${escape(projectName)} 项目周报\n\n${stats.periodStart} 至 ${stats.periodEnd}（${stats.timezone}）\n\n> AI生成，需人工核对。统计截止 ${stats.statsAsOf}；任务/需求期末状态按所选区间末，事项标题按生成时内容。风险按生成时当前快照。\n\n## 系统统计\n\n- 任务：区间完成 ${t.completedCount} 项，重开 ${t.reopenedCount} 项；期末进行中 ${t.inProgressCount} 项，阻塞 ${t.blockedCount} 项。\n- 需求：区间完成 ${r.completedCount} 项，重开 ${r.reopenedCount} 项；期末实现中 ${r.inProgressCount} 项。\n- 状态历史资料不足：任务 ${t.insufficientHistoryCount} 项，需求 ${r.insufficientHistoryCount} 项。\n- 区间实际投入 ${h.interval.totalHours}h：有效任务 ${h.interval.taskHours}h、已取消任务 ${h.interval.cancelledTaskHours}h、非任务 ${h.interval.nonTaskHours}h。\n- 整个任务累计（生成时）：有估算有效任务实际 ${h.cumulative.active.actualHours}h，估算 ${h.cumulative.active.estimateHours}h，偏差 ${h.cumulative.active.deviationHours}h；无估算 ${h.cumulative.unestimated.taskCount} 项，偏差不适用。\n- 当前规则风险 ${stats.risks.total} 项；不含成员工时分布。\n\n## 摘要\n\n${narrative.summary}\n\n## 进展\n\n${narrative.progress}\n\n## 风险说明\n\n${narrative.risks}\n\n## 下期建议\n\n${narrative.nextSteps}`;
}
@Injectable()
export class AiWeeklyReportsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly ai: AiService,
    private readonly reports: ReportsService,
  ) {}
  private commandResult(view: AiRequestView) {
    if (view.status === 'failed' || view.status === 'invalid')
      throw new HttpException(
        {
          code: view.errorCode ?? 'AI_REQUEST_INVALIDATED',
          aiRequestId: view.requestId,
          detail: 'Review the original request before starting a new generation.',
        },
        view.status === 'invalid' ? 409 : view.errorCode === 'AI_TIMEOUT' ? 504 : 502,
      );
    return view;
  }
  async generate(
    actor: Actor,
    tenantId: string,
    projectId: string,
    body: z.infer<typeof reportGenerateBody>,
    key: string,
    stream?: AiGenerationStream,
  ) {
    if (typeof key !== 'string' || !/^[\x21-\x7e]{1,64}$/.test(key))
      throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
    const params = { projectId, ...body };
    const previous = await this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx, write: true });
      return tx.aiRequests.findUnique({
        where: {
          tenantId_userId_feature_requestKey: {
            tenantId,
            userId: actor.userId,
            feature: 'weekly_report',
            requestKey: key,
          },
        },
      });
    });
    if (previous) {
      if (
        previous.projectId !== projectId ||
        requestHash(previous.requestParamsJson) !== requestHash(params)
      )
        throw new BusinessError(409, 'IDEMPOTENCY_CONFLICT');
      return this.commandResult(
        await this.ai.request(actor, tenantId, projectId, {
          id: previous.id,
          feature: 'weekly_report',
        }),
      );
    }
    const facts = await this.reports.facts(actor, tenantId, projectId, body);
    if (!facts.reportable)
      return {
        requestId: null,
        status: 'empty' as const,
        message: '所选区间暂无可报告进展、投入或当前规则风险。',
      };
    const externalRisks = {
      ...facts.stats.risks,
      items: facts.stats.risks.items.map((item) => ({
        ...item,
        actualHours: facts.stats.timeAggregationSent ? item.actualHours : null,
        deviationHours: facts.stats.timeAggregationSent ? item.deviationHours : null,
      })),
    };
    const result = await this.ai.generate(actor, tenantId, {
      feature: 'weekly_report',
      projectId,
      key,
      stream,
      params,
      variables: {
        project: JSON.stringify({
          name: facts.project.name,
          description: modelMarkdown(facts.project.description),
        }),
        period: JSON.stringify({
          periodStart: body.periodStart,
          periodEnd: body.periodEnd,
          timezone: facts.stats.timezone,
          statsAsOf: facts.stats.statsAsOf,
        }),
        progress_summary: JSON.stringify(facts.stats.progress),
        risk_summary: JSON.stringify(externalRisks),
        time_summary: facts.stats.timeAggregationSent
          ? JSON.stringify(facts.stats.time)
          : '[未授权工时聚合外发；不得推测实际投入或个人负载]',
      },
      usesTimeAggregation: facts.stats.timeAggregationSent,
      outputSchema: reportNarrativeSchema.refine(
        (value) => Object.values(value).every((item) => modelMarkdown(item) === item),
        'Raw HTML and images are not allowed.',
      ),
      outputInstructions:
        'Return only JSON {"summary":"Markdown narrative","progress":"Markdown narrative","risks":"Markdown narrative","nextSteps":"Markdown narrative"}. Explain the supplied facts, never generate authoritative statistics, individual time distribution, commitments or tool actions. Do not emit raw HTML or images.',
      commit: async (tx, narrative, context) => {
        await this.reports.createInTransaction(tx, actor, tenantId, projectId, {
          ...body,
          contentMd: content(facts.stats, narrative, facts.project.name),
          stats: facts.stats,
          aiRequestId: context.requestId,
          providerName: context.providerName,
          model: context.model,
          generatedAt: context.generatedAt,
        });
      },
    });
    if (result.replayed) return this.commandResult(result);
    return this.ai.request(actor, tenantId, projectId, {
      id: result.requestId,
      feature: 'weekly_report',
    });
  }
  request(
    actor: Actor,
    tenantId: string,
    projectId: string,
    lookup: { id?: string; key?: string },
  ) {
    return this.ai.request(actor, tenantId, projectId, { ...lookup, feature: 'weekly_report' });
  }
  async stream(
    actor: Actor,
    tenantId: string,
    projectId: string,
    body: z.infer<typeof reportGenerateBody>,
    key: string,
  ) {
    await this.db.$transaction((tx) =>
      this.access.project(actor, tenantId, projectId, { tx, write: true }),
    );
    return aiStreamResponse(
      reportStreamEvent,
      (stream) => this.generate(actor, tenantId, projectId, body, key, stream),
      (content) => {
        const parsed = reportPreviewSchema.safeParse(jsonPrefix(content.slice(0, 60000)));
        return parsed.success ? { type: 'preview', progress: parsed.data } : null;
      },
    );
  }
  cancel(actor: Actor, tenantId: string, projectId: string, requestId: string) {
    return this.ai.cancel(actor, tenantId, projectId, requestId, 'weekly_report');
  }
}
