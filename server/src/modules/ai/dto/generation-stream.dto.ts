import { z } from 'zod';
import { reportGenerateResponse } from '../../reports/dto/reports.dto.js';
import { riskAdviceResponse } from './risk-advice.dto.js';
import { aiRequestStatus } from '../ai-request-status.js';
const text = z.string().max(16000).default('');
export const reportPreviewSchema = z.object({
  summary: text,
  progress: text,
  risks: text,
  nextSteps: text,
});
export const riskAdvicePreviewSchema = z.object({
  riskExplanation: text,
  actions: z.array(z.string().max(4000)).max(8).default([]),
  schedulingBasis: text,
  questions: z.array(z.string().max(2000)).max(8).default([]),
});
export const generationRequestStatus = z.object({
  requestId: z.uuid(),
  status: aiRequestStatus,
  errorCode: z.string().optional(),
  resultUnavailable: z.boolean().optional(),
});
const started = z.object({ type: z.literal('started'), requestId: z.uuidv7() });
const reset = z.object({ type: z.literal('reset') });
const error = z.object({
  type: z.literal('error'),
  status: z.number().int(),
  code: z.number().int(),
  requestId: z.uuidv7().nullable(),
});
export const reportStreamEvent = z.discriminatedUnion('type', [
  started,
  reset,
  error,
  z.object({ type: z.literal('preview'), progress: reportPreviewSchema }),
  z.object({ type: z.literal('completed'), result: reportGenerateResponse }),
]);
export const riskAdviceStreamEvent = z.discriminatedUnion('type', [
  started,
  reset,
  error,
  z.object({ type: z.literal('preview'), progress: riskAdvicePreviewSchema }),
  z.object({ type: z.literal('completed'), result: riskAdviceResponse }),
]);
