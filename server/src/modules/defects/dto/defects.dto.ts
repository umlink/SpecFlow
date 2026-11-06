import {
  documentFieldsSchema,
  documentResponseSchema,
} from '../../../common/rich-text/rich-text.js';
import { z } from 'zod';
import { businessCodeSchema } from '../../work-items/business-code.js';
import {
  markdownSchema,
  attachmentsSchema,
  pageQuery,
  prioritySchema,
  userSummary,
} from '../../work-items/work-item.dto.js';
import { defectStatus } from '../defect-status.js';

export { defectStatus } from '../defect-status.js';
export const defectResolution = z.enum([
  'fixed',
  'not_a_bug',
  'duplicate',
  'cannot_reproduce',
  'wont_fix',
  'design_change_required',
]);
export const defectSeverity = z.enum(['critical', 'high', 'medium', 'low']);
export const defectPersonScope = z.enum(['assigned_to_me', 'reported_by_me', 'all', 'selected']);
export const defectPersonField = z.enum(['assignee', 'reporter']);
const sourceTestEvidence = z
  .strictObject({
    refs: z.array(z.string().max(500)).max(10).default([]),
    notesMd: markdownSchema.nullish(),
  })
  .optional();
const queryArray = <T extends z.ZodType>(item: T) =>
  z.preprocess(
    (value) => (value === undefined ? undefined : Array.isArray(value) ? value : [value]),
    z.array(item).max(50).optional(),
  );

export const defectQuery = z
  .strictObject({
    ...pageQuery,
    personScope: defectPersonScope.default('assigned_to_me'),
    personField: defectPersonField.optional(),
    personIds: queryArray(z.uuid()),
    requirementIds: queryArray(z.uuid()),
    iterationIds: queryArray(z.uuid()),
    status: queryArray(defectStatus),
    resolution: queryArray(defectResolution),
    severity: queryArray(defectSeverity),
    priority: queryArray(prioritySchema),
    keyword: z.string().trim().max(100).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.personScope === 'selected' && (!value.personField || !value.personIds?.length)) {
      ctx.addIssue({
        code: 'custom',
        path: ['personIds'],
        message: 'Selected people are required.',
      });
    }
    if (value.personScope !== 'selected' && (value.personField || value.personIds?.length)) {
      ctx.addIssue({
        code: 'custom',
        path: ['personScope'],
        message: 'People filters require selected scope.',
      });
    }
  });

export const defectCreate = z.strictObject({
  documents: documentFieldsSchema([
    'descriptionMd',
    'expectedMd',
    'actualMd',
    'reproStepsMd',
    'environmentMd',
  ]),
  title: z.string().trim().min(1).max(200),
  descriptionMd: markdownSchema.nullable().optional(),
  expectedMd: markdownSchema.nullable().optional(),
  actualMd: markdownSchema.nullable().optional(),
  reproStepsMd: markdownSchema.nullable().optional(),
  environmentMd: markdownSchema.nullable().optional(),
  attachments: attachmentsSchema.default({ mountIds: [] }),
  severity: defectSeverity.default('medium'),
  priority: prioritySchema.default('P2'),
  requirementId: z.uuid().nullable().optional(),
  iterationId: z.uuid().nullable().optional(),
  assigneeId: z.uuid().nullable().optional(),
  relatedTaskId: z.uuid().nullable().optional(),
  sourceTestRunItemId: z.uuid().nullable().optional(),
});

export const defectPatch = z.strictObject({
  documents: documentFieldsSchema([
    'descriptionMd',
    'expectedMd',
    'actualMd',
    'reproStepsMd',
    'environmentMd',
  ]),
  version: z.number().int().nonnegative(),
  title: z.string().trim().min(1).max(200).optional(),
  descriptionMd: markdownSchema.nullable().optional(),
  expectedMd: markdownSchema.nullable().optional(),
  actualMd: markdownSchema.nullable().optional(),
  reproStepsMd: markdownSchema.nullable().optional(),
  environmentMd: markdownSchema.nullable().optional(),
  attachments: attachmentsSchema.optional(),
  severity: defectSeverity.optional(),
  priority: prioritySchema.optional(),
  requirementId: z.uuid().nullable().optional(),
  iterationId: z.uuid().nullable().optional(),
  assigneeId: z.uuid().nullable().optional(),
  relatedTaskId: z.uuid().nullable().optional(),
});

export const defectTransition = z.strictObject({
  version: z.number().int().nonnegative(),
  to: defectStatus,
  resolution: defectResolution.nullable().optional(),
  reasonMd: markdownSchema.nullable().optional(),
});

export const defectCiCallback = z.strictObject({
  version: z.number().int().nonnegative(),
  result: z.enum(['fix_available', 'not_fixed']),
  summaryMd: markdownSchema.nullable().optional(),
  commitSha: z.string().trim().max(200).nullable().optional(),
  branch: z.string().trim().max(200).nullable().optional(),
  pullRequestUrl: z.url().max(1000).nullable().optional(),
  ciRunUrl: z.url().max(1000).nullable().optional(),
  clientName: z.string().trim().max(100).nullable().optional(),
  checks: z
    .array(
      z.strictObject({
        name: z.string().trim().min(1).max(120),
        status: z.enum(['passed', 'failed', 'skipped', 'unknown']),
        details: z.string().max(500).nullable().optional(),
      }),
    )
    .max(100)
    .optional(),
});

export const defectSummary = z.strictObject({
  id: z.uuid(),
  code: businessCodeSchema,
  projectId: z.uuid(),
  title: z.string(),
  status: defectStatus,
  resolution: defectResolution.nullable(),
  severity: defectSeverity,
  priority: prioritySchema,
  reporter: userSummary,
  assignee: userSummary.nullable(),
  requirement: z
    .strictObject({ id: z.uuid(), code: businessCodeSchema, title: z.string() })
    .nullable(),
  iteration: z
    .strictObject({ id: z.uuid(), code: businessCodeSchema, name: z.string() })
    .nullable(),
  requirementSnapshot: z
    .strictObject({ code: z.string().nullable(), title: z.string().nullable() })
    .nullable(),
  iterationSnapshot: z
    .strictObject({ code: z.string().nullable(), name: z.string().nullable() })
    .nullable(),
  source: z
    .strictObject({
      testRunId: z.uuid().nullable(),
      testRunItemId: z.uuid().nullable(),
      testCaseId: z.uuid().nullable(),
      caseCode: z.string().nullable(),
      caseTitle: z.string().nullable(),
      failedStepId: z.string().nullable(),
    })
    .nullable(),
  relatedTaskId: z.uuid().nullable(),
  version: z.number().int().nonnegative(),
  createdBy: userSummary,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const defectResponse = defectSummary.extend({
  documents: documentResponseSchema,
  descriptionMd: z.string().nullable(),
  expectedMd: z.string().nullable(),
  actualMd: z.string().nullable(),
  reproStepsMd: z.string().nullable(),
  environmentMd: z.string().nullable(),
  resolutionReasonMd: z.string().nullable(),
  sourceObservedMd: z.string().nullable(),
  sourceEvidence: sourceTestEvidence.nullable(),
  latestFix: z
    .strictObject({
      commitSha: z.string().nullable(),
      branch: z.string().nullable(),
      pullRequestUrl: z.string().nullable(),
      ciRunUrl: z.string().nullable(),
      summaryMd: z.string().nullable(),
      clientName: z.string().nullable(),
      reportedAt: z.iso.datetime().nullable(),
    })
    .nullable(),
  startedAt: z.iso.datetime().nullable(),
  fixedAt: z.iso.datetime().nullable(),
  closedAt: z.iso.datetime().nullable(),
});

export const defectList = z.strictObject({
  items: z.array(defectSummary),
  total: z.number().int().nonnegative(),
  pageInfo: z.strictObject({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});

export const defectHistoryItem = z.strictObject({
  id: z.uuid(),
  fromStatus: defectStatus.nullable(),
  toStatus: defectStatus,
  resolution: defectResolution.nullable(),
  reasonMd: z.string().nullable(),
  actor: userSummary,
  source: z.string(),
  createdAt: z.iso.datetime(),
});
export const defectHistory = z.strictObject({
  items: z.array(defectHistoryItem),
  total: z.number().int().nonnegative(),
  pageInfo: z.strictObject({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});

export const defectCreateFromTest = defectCreate.extend({
  sourceTestRunItemId: z.uuid(),
});

export type DefectQuery = z.infer<typeof defectQuery>;
export type DefectCreate = z.infer<typeof defectCreate>;
export type DefectPatch = z.infer<typeof defectPatch>;
export type DefectTransition = z.infer<typeof defectTransition>;
