import { apiClient, idempotentWriteApi, readApi } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';
import {
  contentChangeContextSchema,
  contentChangeReadSchema,
  testCaseListSchema,
  testCaseSchema,
} from './schemas';
import type { TestCaseListQuery } from './schemas';

const headers = (key: string) => ({ 'Idempotency-Key': key, 'idempotency-key': key });
const casesPath = '/api/tenants/{tenantId}/projects/{projectId}/test-cases' as const;
const runQuery = (query: TestCaseListQuery) => query;
export function listTestCases(
  tenantId: string,
  projectId: string,
  query: TestCaseListQuery,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(casesPath, {
        params: { path: { tenantId, projectId }, query: runQuery(query) },
        signal,
      }),
    testCaseListSchema,
  );
}
export function getTestCase(
  tenantId: string,
  projectId: string,
  caseId: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/test-cases/{caseId}', {
        params: { path: { tenantId, projectId, caseId } },
        signal,
      }),
    testCaseSchema,
  );
}
export type TestCaseCreateBody =
  operations['createTestCase']['requestBody']['content']['application/json'];
export type TestCasePatchBody =
  operations['updateTestCase']['requestBody']['content']['application/json'];
export type TestCaseActionBody =
  operations['retireTestCase']['requestBody']['content']['application/json'];
export type TestCaseSmokeBody =
  operations['setTestCaseSmokeStatus']['requestBody']['content']['application/json'];
const caseResponseSchema = testCaseSchema;

export async function createTestCase(
  tenantId: string,
  projectId: string,
  requirementId: string,
  body: TestCaseCreateBody,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/test-cases', {
        params: { path: { tenantId, projectId, id: requirementId }, header: headers(key) },
        body,
      }),
    caseResponseSchema,
  );
}
export async function updateTestCase(
  tenantId: string,
  projectId: string,
  caseId: string,
  body: TestCasePatchBody,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.PATCH('/api/tenants/{tenantId}/projects/{projectId}/test-cases/{caseId}', {
        params: { path: { tenantId, projectId, caseId }, header: headers(key) },
        body,
      }),
    caseResponseSchema,
  );
}
export async function retireTestCase(
  tenantId: string,
  projectId: string,
  caseId: string,
  body: TestCaseActionBody,
  action: 'retire' | 'restore',
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        `/api/tenants/{tenantId}/projects/{projectId}/test-cases/{caseId}/${action}` as const,
        {
          params: { path: { tenantId, projectId, caseId }, header: headers(key) },
          body,
        },
      ),
    caseResponseSchema,
  );
}

const changeContextPath =
  '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/content-change-context' as const;
export function getContentChangeContext(
  tenantId: string,
  projectId: string,
  requirementId: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(changeContextPath, {
        params: { path: { tenantId, projectId, id: requirementId } },
        signal,
      }),
    contentChangeContextSchema,
  );
}
export function markTestCaseChangeRead(
  tenantId: string,
  projectId: string,
  requirementId: string,
  revision: number,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/content-change-reads',
        {
          params: { path: { tenantId, projectId, id: requirementId }, header: headers(key) },
          body: { revision },
        },
      ),
    contentChangeReadSchema,
  );
}
export function setTestCaseExecutionStatus(
  tenantId: string,
  projectId: string,
  caseId: string,
  body: { version: number; status: 'pending' | 'passed' | 'failed' },
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/test-cases/{caseId}/execution-status',
        { params: { path: { tenantId, projectId, caseId }, header: headers(key) }, body },
      ),
    testCaseSchema,
  );
}

export function setTestCaseSmokeStatus(
  tenantId: string,
  projectId: string,
  caseId: string,
  body: TestCaseSmokeBody,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/test-cases/{caseId}/smoke-status',
        { params: { path: { tenantId, projectId, caseId }, header: headers(key) }, body },
      ),
    testCaseSchema,
  );
}
