import { childTasksSchema } from './schemas';
import { apiClient, apiError, expectApi, idempotentWriteApi, readApi } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';
import {
  taskDetailSchema,
  taskWriteResultSchema,
  taskHistorySchema,
  taskListSchema,
} from './schemas';
import type {
  TaskDetail,
  TaskWriteResult,
  TaskFormValues,
  TaskPriority,
  TaskStatus,
} from './schemas';

const idempotencyHeaders = (key: string) => ({
  'Idempotency-Key': key,
  'idempotency-key': key,
});
const taskPath = '/api/tenants/{tenantId}/projects/{projectId}/tasks' as const;
type ListQuery = NonNullable<NonNullable<operations['listTasks']['parameters']>['query']>;
export type TaskFilters = {
  labelId?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string;
  unassigned?: boolean;
  requirementId?: string;
  unlinked?: boolean;
  iterationId?: string;
  unplanned?: boolean;
  code?: string;
};
export function taskFilterQuery(filters: TaskFilters): Omit<ListQuery, 'cursor' | 'limit'> {
  return {
    ...(filters.labelId ? { labelId: filters.labelId } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.priority ? { priority: filters.priority } : {}),
    ...(filters.assigneeId ? { assigneeId: filters.assigneeId } : {}),
    ...(filters.unassigned ? { unassigned: 'true' as const } : {}),
    ...(filters.unlinked
      ? { unlinked: 'true' as const }
      : filters.requirementId
        ? { requirementId: filters.requirementId }
        : {}),
    ...(filters.iterationId ? { iterationId: filters.iterationId } : {}),
    ...(filters.unplanned ? { unplanned: 'true' as const } : {}),
    ...(filters.code?.trim() ? { code: filters.code.trim() } : {}),
  };
}
export function listTasks(
  tenantId: string,
  projectId: string,
  filters: TaskFilters,
  cursor: string | null,
  limit: number,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(taskPath, {
        params: {
          path: { tenantId, projectId },
          query: { ...taskFilterQuery(filters), limit, ...(cursor ? { cursor } : {}) },
        },
        signal,
      }),
    taskListSchema,
  );
}
export function getTask(
  tenantId: string,
  projectId: string,
  taskId: string,
  signal: AbortSignal,
): Promise<TaskDetail> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}', {
        params: { path: { tenantId, projectId, id: taskId } },
        signal,
      }),
    taskDetailSchema,
  );
}
/**
 * With a linked requirement the iteration follows the requirement, so the
 * iterationId field is omitted entirely and the server derives it.
 */
function createBody(values: TaskFormValues) {
  return {
    title: values.title.trim(),
    ...(values.documents ? { documents: values.documents } : {}),
    descriptionMd: values.descriptionMd.trim() ? values.descriptionMd : null,
    priority: values.priority,
    assigneeId: values.assigneeId || null,
    requirementId: values.requirementId || null,
    ...(values.requirementId ? {} : { iterationId: values.iterationId || null }),
    estimateHours: values.estimateHours || null,
    dueDate: values.dueDate || null,
  };
}
export function createTask(
  tenantId: string,
  projectId: string,
  values: TaskFormValues,
  idempotencyKey: string,
  parentTaskId?: string,
  confirmCompletedRequirement = false,
): Promise<TaskDetail> {
  return idempotentWriteApi(
    () =>
      apiClient.POST(taskPath, {
        params: { path: { tenantId, projectId }, header: idempotencyHeaders(idempotencyKey) },
        body: {
          ...createBody(values),
          ...(parentTaskId ? { parentTaskId } : {}),
          ...(confirmCompletedRequirement ? { confirmCompletedRequirement: true } : {}),
        },
      }),
    taskDetailSchema,
  );
}
export async function updateTask(
  tenantId: string,
  projectId: string,
  taskId: string,
  values: Pick<TaskFormValues, 'documents' | 'title' | 'descriptionMd'>,
  version: number,
  previous?: Pick<TaskFormValues, 'documents' | 'title' | 'descriptionMd'>,
): Promise<TaskWriteResult> {
  const title = values.title.trim();
  const descriptionMd = values.descriptionMd.trim() ? values.descriptionMd : null;
  const previousDescription = previous?.descriptionMd.trim() ? previous.descriptionMd : null;
  const result = await apiClient.PATCH('/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}', {
    params: { path: { tenantId, projectId, id: taskId } },
    body: {
      version,
      ...(previous?.title === title ? {} : { title }),
      ...(values.documents &&
      JSON.stringify(values.documents) !== JSON.stringify(previous?.documents)
        ? { documents: values.documents }
        : {}),
      ...(previous && previousDescription === descriptionMd ? {} : { descriptionMd }),
    },
  });
  return expectApi(result, taskWriteResultSchema);
}
export async function updateTaskFields(
  tenantId: string,
  projectId: string,
  taskId: string,
  fields: {
    labelIds?: string[];
    priority?: TaskPriority;
    assigneeId?: string | null;
    iterationId?: string | null;
    estimateHours?: string | null;
    dueDate?: string | null;
  },
  version: number,
): Promise<TaskWriteResult> {
  const result = await apiClient.PATCH('/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}', {
    params: { path: { tenantId, projectId, id: taskId } },
    body: {
      version,
      ...(fields.labelIds !== undefined ? { labelIds: fields.labelIds } : {}),
      ...(fields.priority ? { priority: fields.priority } : {}),
      ...(fields.assigneeId !== undefined ? { assigneeId: fields.assigneeId } : {}),
      ...(fields.iterationId !== undefined ? { iterationId: fields.iterationId } : {}),
      ...(fields.estimateHours !== undefined ? { estimateHours: fields.estimateHours } : {}),
      ...(fields.dueDate !== undefined ? { dueDate: fields.dueDate } : {}),
    },
  });
  return expectApi(result, taskWriteResultSchema);
}
/** Mounting or unmounting attachments; resubmitting the full mount set activates temp uploads. */
export async function attachTaskFiles(
  tenantId: string,
  projectId: string,
  taskId: string,
  mountIds: string[],
  version: number,
): Promise<TaskWriteResult> {
  const result = await apiClient.PATCH('/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}', {
    params: { path: { tenantId, projectId, id: taskId } },
    body: { version, attachments: { mountIds } },
  });
  return expectApi(result, taskWriteResultSchema);
}
/** 204 responses carry no envelope, so deletion skips response parsing. */
export async function deleteTask(
  tenantId: string,
  projectId: string,
  taskId: string,
  version: number,
  idempotencyKey: string,
): Promise<void> {
  const result = await apiClient.DELETE('/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}', {
    params: {
      path: { tenantId, projectId, id: taskId },
      query: { version },
      header: idempotencyHeaders(idempotencyKey),
    },
  });
  if (!result.response.ok) throw apiError(result.response.status, result.error);
}
export function transitionTask(
  tenantId: string,
  projectId: string,
  taskId: string,
  to: Exclude<TaskStatus, 'done' | 'cancelled'>,
  version: number,
  options: { blockedReason?: string; idempotencyKey: string },
): Promise<TaskWriteResult> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}/transition', {
        params: {
          path: { tenantId, projectId, id: taskId },
          header: idempotencyHeaders(options.idempotencyKey),
        },
        body: {
          version,
          to,
          ...(options.blockedReason ? { blockedReason: options.blockedReason } : {}),
        },
      }),
    taskWriteResultSchema,
  );
}
export function completeTask(
  tenantId: string,
  projectId: string,
  taskId: string,
  version: number,
  idempotencyKey: string,
): Promise<TaskWriteResult> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}/transition', {
        params: {
          path: { tenantId, projectId, id: taskId },
          header: idempotencyHeaders(idempotencyKey),
        },
        body: { version, to: 'done' },
      }),
    taskWriteResultSchema,
  );
}
export function cancelTask(
  tenantId: string,
  projectId: string,
  taskId: string,
  version: number,
  idempotencyKey: string,
): Promise<TaskWriteResult> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}/cancel', {
        params: {
          path: { tenantId, projectId, id: taskId },
          header: idempotencyHeaders(idempotencyKey),
        },
        body: { version, confirm: true },
      }),
    taskWriteResultSchema,
  );
}
export function reopenTask(
  tenantId: string,
  projectId: string,
  taskId: string,
  version: number,
  idempotencyKey: string,
): Promise<TaskWriteResult> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}/reopen', {
        params: {
          path: { tenantId, projectId, id: taskId },
          header: idempotencyHeaders(idempotencyKey),
        },
        body: { version, confirm: true },
      }),
    taskWriteResultSchema,
  );
}
export function listTaskHistory(
  tenantId: string,
  projectId: string,
  taskId: string,
  signal: AbortSignal,
  cursor?: string,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}/history', {
        params: {
          path: { tenantId, projectId, id: taskId },
          query: { limit: 20, ...(cursor ? { cursor } : {}) },
        },
        signal,
      }),
    taskHistorySchema,
  );
}

export function listChildTasks(
  tenantId: string,
  projectId: string,
  id: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}/children', {
        params: { path: { tenantId, projectId, id } },
        signal,
      }),
    childTasksSchema,
  );
}
