import { z } from 'zod';
import { prioritySchema } from '../../work-items/work-item.dto.js';
import { riskTypeSchema } from '../../insights/dto/insights.dto.js';
import { modelMarkdown } from '../ai-input.js';
export const riskAdviceBody = z
  .strictObject({
    riskType: riskTypeSchema,
    subjectId: z.uuid().optional(),
    dataAsOf: z.iso.datetime(),
  })
  .refine(
    (value) => value.riskType === 'project_due' || value.subjectId !== undefined,
    'This risk requires a subject ID.',
  );
const narrative = z
  .string()
  .trim()
  .min(1)
  .max(10000)
  .refine((value) => modelMarkdown(value) === value, 'Raw HTML and images are not allowed.');
export const riskAdviceOutput = z.strictObject({
  riskExplanation: narrative,
  priority: prioritySchema,
  actions: z.array(narrative).min(1).max(8),
  schedulingBasis: narrative,
  questions: z.array(narrative).max(8),
});
export const riskAdviceBasis = z.strictObject({
  dataAsOf: z.string(),
  requestedDataAsOf: z.string(),
  riskType: riskTypeSchema,
  subjectId: z.uuid(),
  subjectVersion: z.number().int().nullable(),
  projectVersion: z.number().int(),
  settingsVersion: z.number().int(),
  timeAggregationSent: z.boolean(),
  refreshRecommended: z.literal(true),
});
export const riskAdviceResponse = z.union([
  z.strictObject({
    requestId: z.uuid(),
    status: z.literal('success'),
    advice: riskAdviceOutput,
    basedOn: riskAdviceBasis,
  }),
  z.strictObject({ requestId: z.uuid(), status: z.literal('processing') }),
]);
