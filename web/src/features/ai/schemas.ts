import { prioritySchema } from '@/lib/work-item-definitions';
import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const version = z.number().int().nonnegative();
export const aiFeatureSchema = z.enum([
  'breakdown',
  'weekly_report',
  'risk_advice',
  'requirement_analysis',
  'test_case_generation',
  'test_case_impact_analysis',
  'test_case_increment_generation',
]);
export const aiFeatures = aiFeatureSchema.options;
export const aiFeatureLabels: Record<z.infer<typeof aiFeatureSchema>, string> = {
  breakdown: '需求拆解',
  weekly_report: '项目周报',
  risk_advice: '风险建议',
  requirement_analysis: '需求分析',
  test_case_generation: '测试用例生成',
  test_case_impact_analysis: '测试用例影响分析',
  test_case_increment_generation: '测试用例增量建议',
};
export const aiSettingsSchema = z.object({
  aiEnabled: z.boolean(),
  allowTimeAggregationExternal: z.boolean(),
  aiMonthlyQuota: z.number().int(),
  version,
}) satisfies z.ZodType<
  operations['getAiSettings']['responses'][200]['content']['application/json']['data']
>;
export const aiProviderSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  baseUrl: z.string(),
  hasApiKey: z.boolean(),
  enabled: z.boolean(),
  timeoutSeconds: z.number().int(),
  version,
  insecureConnection: z.boolean(),
  affectedFeatures: z.array(aiFeatureSchema),
}) satisfies z.ZodType<
  operations['listAiProviders']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const aiProviderListSchema = z.object({
  items: z.array(aiProviderSchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
}) satisfies z.ZodType<
  operations['listAiProviders']['responses'][200]['content']['application/json']['data']
>;
export const aiFeatureConfigSchema = z.object({
  feature: aiFeatureSchema,
  enabled: z.boolean(),
  providerId: z.uuid().nullable(),
  model: z.string().nullable(),
  temperature: z.number().nullable(),
  contextTokens: z.number().int().nullable(),
  maxOutputTokens: z.number().int(),
  promptTemplate: z.string().nullable(),
  version,
  isCustom: z.boolean(),
}) satisfies z.ZodType<
  operations['getAiFeature']['responses'][200]['content']['application/json']['data']
>;
export const aiTemplateSchema = z.object({
  feature: aiFeatureSchema,
  builtInTemplate: z.string(),
  effectiveTemplate: z.string(),
  variables: z.array(z.string()),
  readOnlyConstraints: z.string(),
  isCustom: z.boolean(),
}) satisfies z.ZodType<
  operations['getAiTemplate']['responses'][200]['content']['application/json']['data']
>;
export const aiTemplatePreviewSchema = z.object({
  preview: z.string(),
  usesVirtualData: z.literal(true),
  callsProvider: z.literal(false),
}) satisfies z.ZodType<
  operations['previewAiTemplate']['responses'][200]['content']['application/json']['data']
>;
export const aiUsageSchema = z.object({
  month: z.string(),
  items: z.array(
    z.object({
      feature: z.enum([
        'breakdown',
        'weekly_report',
        'risk_advice',
        'requirement_analysis',
        'test_case_generation',
        'test_case_impact_analysis',
        'test_case_increment_generation',
        'connection_test',
      ]),
      callCount: z.number().int(),
      attemptCount: z.number().int(),
      successCount: z.number().int(),
      successfulCallCount: z.number().int(),
      successRate: z.number().nullable(),
      promptTokens: z.string(),
      completionTokens: z.string(),
      totalTokens: z.string(),
      estimatedTokens: z.string(),
    }),
  ),
  organizationTotalTokens: z.string(),
  monthlyQuota: z.number().int(),
  remainingTokens: z.string(),
  quotaIsBillingHardLimit: z.literal(false),
}) satisfies z.ZodType<
  operations['getAiUsage']['responses'][200]['content']['application/json']['data']
>;
export const connectionTestResultSchema = z.object({
  requestId: z.uuid(),
  status: z.enum(['processing', 'success', 'failed', 'invalid']),
  latencyMs: z.number().int().nullable(),
  errorCode: z.string().nullable(),
}) satisfies z.ZodType<
  operations['testAiConnection']['responses'][200]['content']['application/json']['data']
>;
export const providerFormSchema = z.object({
  name: z.string().trim().min(1, '请输入名称').max(120, '名称不能超过 120 个字符'),
  baseUrl: z.url('请输入有效的 Base URL').max(500),
  apiKey: z.string().trim().max(500),
  timeoutSeconds: z.number().int().min(1).max(60),
  enabled: z.boolean(),
});
export type AiSettings = z.infer<typeof aiSettingsSchema>;
export type AiProvider = z.infer<typeof aiProviderSchema>;
export type AiProviderList = z.infer<typeof aiProviderListSchema>;
export type AiFeatureConfig = z.infer<typeof aiFeatureConfigSchema>;
export type AiTemplate = z.infer<typeof aiTemplateSchema>;
export type AiUsage = z.infer<typeof aiUsageSchema>;
export type AiFeature = z.infer<typeof aiFeatureSchema>;
export type ConnectionTestResult = z.infer<typeof connectionTestResultSchema>;
export type ProviderForm = z.infer<typeof providerFormSchema>;

export const breakdownDraftSchema = z.object({
  title: z.string(),
  descriptionMd: z.string().nullable(),
  priority: prioritySchema,
  estimateHours: z.string().nullable(),
});
export const breakdownResultSchema = z.union([
  z.object({
    requestId: z.uuid(),
    sourceVersion: z.number().int(),
    status: z.literal('success'),
    answerMd: z.string(),
    drafts: z.array(breakdownDraftSchema.extend({ sourceIds: z.array(z.string()).min(1) })).max(8),
    assessment: z.array(
      z.object({
        requirement: z.string(),
        coverage: z.enum(['covered', 'partial', 'uncovered', 'uncertain']),
        taskIds: z.array(z.uuid()),
        sourceIds: z.array(z.string()),
        explanation: z.string(),
      }),
    ),
    questions: z.array(z.string()),
    sources: z.array(
      z.object({
        sourceId: z.string(),
        name: z.string(),
        category: z.enum(['brief', 'prd', 'prototype']),
        resourceId: z.uuid().nullable(),
        contentRevision: z.number().int(),
      }),
    ),
    contextHash: z.string().length(64),
    staticPrototypeOnly: z.literal(true),
  }),
  z.object({
    requestId: z.uuid(),
    sourceVersion: z.number().int(),
    status: z.literal('processing'),
  }),
]);
export const riskAdviceSchema = z.union([
  z.object({
    requestId: z.uuid(),
    status: z.literal('success'),
    advice: z.object({
      riskExplanation: z.string(),
      priority: prioritySchema,
      actions: z.array(z.string()).min(1).max(8),
      schedulingBasis: z.string(),
      questions: z.array(z.string()).max(8),
    }),
    basedOn: z.object({
      dataAsOf: z.string(),
      requestedDataAsOf: z.string(),
      riskType: z.string(),
      subjectId: z.uuid(),
      subjectVersion: z.number().int().nullable(),
      projectVersion: z.number().int(),
      settingsVersion: z.number().int(),
      timeAggregationSent: z.boolean(),
      refreshRecommended: z.literal(true),
    }),
  }),
  z.object({ requestId: z.uuid(), status: z.literal('processing') }),
]);
export type BreakdownDraft = z.infer<typeof breakdownDraftSchema>;
export type BreakdownResult = z.infer<typeof breakdownResultSchema>;
export const breakdownMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  contentMd: z.string().trim().min(1).max(20000),
  drafts: z.array(breakdownDraftSchema).max(8).optional(),
});
export type BreakdownMessage = z.infer<typeof breakdownMessageSchema>;
export const breakdownStreamSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('started'), requestId: z.uuid() }),
  z.object({ type: z.literal('preview'), text: z.string().max(65536) }),
  z.object({ type: z.literal('reset') }),
  z.object({ type: z.literal('completed'), result: breakdownResultSchema }),
  z.object({
    type: z.literal('error'),
    status: z.number().int(),
    code: z.number().int(),
    requestId: z.uuid().nullable(),
  }),
]) satisfies z.ZodType<
  operations['streamRequirementBreakdown']['responses'][200]['content']['text/event-stream']
>;
export const breakdownRequestSchema = z.object({
  requestId: z.uuid(),
  status: z.enum(['processing', 'success', 'failed', 'invalid']),
  errorCode: z.string().nullable(),
  resultUnavailable: z.boolean(),
}) satisfies z.ZodType<
  operations['getRequirementBreakdownRequest']['responses'][200]['content']['application/json']['data']
>;
export type RiskAdvice = z.infer<typeof riskAdviceSchema>;

export const riskAdviceProgressSchema = z.object({
  riskExplanation: z.string(),
  actions: z.array(z.string()),
  schedulingBasis: z.string(),
  questions: z.array(z.string()),
});
export const riskAdviceRequestSchema = z.object({
  requestId: z.uuid(),
  status: z.enum(['processing', 'success', 'failed', 'invalid']),
  errorCode: z.string().optional(),
  resultUnavailable: z.boolean().optional(),
});
export const riskAdviceStreamSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('started'), requestId: z.uuid() }),
  z.object({ type: z.literal('preview'), progress: riskAdviceProgressSchema }),
  z.object({ type: z.literal('reset') }),
  z.object({ type: z.literal('completed'), result: riskAdviceSchema }),
  z.object({
    type: z.literal('error'),
    status: z.number(),
    code: z.number(),
    requestId: z.uuid().nullable(),
  }),
]);
export type RiskAdviceProgress = z.infer<typeof riskAdviceProgressSchema>;
