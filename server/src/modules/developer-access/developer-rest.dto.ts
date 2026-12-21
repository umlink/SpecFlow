import { z } from 'zod';
import { technicalPlanResponse } from '../tasks/dto/task-technical-plans.dto.js';
import { codingRulesSnapshot } from '../projects/dto/project-coding-rules.dto.js';
import { requirementResponse } from '../requirements/dto/requirements.dto.js';
import { taskResponse, taskList } from '../tasks/dto/tasks.dto.js';
import { resourceNode, resourceMarkdown } from '../requirements/dto/requirement-resources.dto.js';
import { developerTaskCommit } from './developer-task.dto.js';
import { schedulableIterationStatus } from '../iterations/iteration-status.js';

export const sessionResponse = z.strictObject({
  accessToken: z.string(),
  tokenType: z.literal('Bearer'),
  expiresIn: z.number().int().positive(),
  expiresAt: z.iso.datetime(),
  userId: z.uuid(),
  tenantId: z.uuid(),
  personalTokenId: z.uuid(),
  capabilities: z.array(z.string()),
});
export const tenantContextResponse = z.strictObject({
  tenant: z.strictObject({ id: z.uuid(), name: z.string(), status: z.string() }),
  userId: z.uuid(),
  userDisplayName: z.string().nullable(),
  token: z
    .strictObject({
      name: z.string(),
      expiresAt: z.iso.datetime(),
    })
    .nullable(),
  readableProjectCount: z.number().int().nonnegative(),
});
const pageInfo = z.strictObject({ hasMore: z.boolean(), nextCursor: z.string().nullable() });
export const projectsResponse = z.strictObject({
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      key: z.string(),
      name: z.string(),
      status: z.string(),
      version: z.number().int(),
      updatedAt: z.iso.datetime(),
      role: z.string().nullable(),
      openTaskCount: z.number().int(),
    }),
  ),
  total: z.number().int(),
  pageInfo,
  readOnly: z.boolean(),
});
const iteration = z
  .strictObject({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
    goalMd: z.string().nullable(),
    status: z.string(),
    version: z.number().int(),
  })
  .nullable();
export const availableIterationsResponse = z.strictObject({
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      code: z.string(),
      name: z.string(),
      status: schedulableIterationStatus,
      version: z.number().int().nonnegative(),
      plannedStartDate: z.string(),
      plannedEndDate: z.string(),
    }),
  ),
  total: z.number().int().nonnegative(),
  pageInfo,
  readOnly: z.boolean(),
});
const readableNode = resourceNode.extend({ contentRead: z.boolean() });
export const requirementContextResponse = z.strictObject({
  requirement: requirementResponse,
  iteration,
  prds: z.strictObject({
    treeVersion: z.number().int(),
    items: z.array(readableNode),
    document: resourceMarkdown.nullable(),
  }),
  tasks: taskList.nullable(),
  relatedTasksIncluded: z.boolean(),
  prototypes: z.strictObject({ items: z.array(readableNode) }),
  otherAttachmentsRead: z.literal(false),
  readOnly: z.literal(true),
});
export const taskContextResponse = z.strictObject({
  task: taskResponse,
  plan: technicalPlanResponse.optional(),
  codingRules: codingRulesSnapshot.optional(),
  requirementHash: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  requirement: requirementContextResponse.nullable(),
  iteration,
  availableActions: z.array(z.string()),
  readOnly: z.boolean(),
});
export const myTasksResponse = z.strictObject({
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      code: z.string(),
      title: z.string(),
      status: z.string(),
      priority: z.string(),
      iterationId: z.uuid().nullable(),
      requirementId: z.uuid().nullable(),
      version: z.number().int(),
      updatedAt: z.iso.datetime(),
      needsClarification: z.boolean(),
    }),
  ),
  total: z.number().int(),
  pageInfo,
  groupBy: z.literal('iterationId'),
  readOnly: z.boolean(),
});
export const taskWriteResponse = developerTaskCommit.extend({
  appliedVersion: z.number().int(),
  replayed: z.boolean(),
});
