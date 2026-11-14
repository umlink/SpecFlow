import { apiClient, idempotentWriteApi, readApi } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';
import { z } from 'zod';
import {
  generationSchema,
  impactAnalysisSchema,
  testCaseAiContextSchema,
  contentChangeReadSchema,
  testCaseAiRequestSchema,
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
export type TestCaseGenerationConfirmBody =
  operations['confirmTestCaseGeneration']['requestBody']['content']['application/json'];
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

const aiContextPath =
  '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/test-case-ai-context' as const;
export function getTestCaseAiContext(
  tenantId: string,
  projectId: string,
  requirementId: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(aiContextPath, {
        params: { path: { tenantId, projectId, id: requirementId } },
        signal,
      }),
    testCaseAiContextSchema,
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
export function startTestCaseGeneration(
  tenantId: string,
  projectId: string,
  requirementId: string,
  body: { mode: 'initial' } | { mode: 'incremental'; analysisRequestId: string },
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/test-case-generations',
        {
          params: { path: { tenantId, projectId, id: requirementId }, header: headers(key) },
          body,
        },
      ),
    generationSchema,
  );
}
export function startImpactAnalysis(
  tenantId: string,
  projectId: string,
  requirementId: string,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/test-case-impact-analyses',
        {
          params: { path: { tenantId, projectId, id: requirementId }, header: headers(key) },
        },
      ),
    impactAnalysisSchema,
  );
}
export function getTestCaseAiRequest(
  tenantId: string,
  projectId: string,
  requirementId: string,
  requestId: string,
  signal?: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/test-case-ai-requests/{requestId}',
        {
          params: { path: { tenantId, projectId, id: requirementId, requestId } },
          signal,
        },
      ),
    testCaseAiRequestSchema,
  );
}
export function confirmTestCaseGeneration(
  tenantId: string,
  projectId: string,
  requirementId: string,
  requestId: string,
  body: TestCaseGenerationConfirmBody,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/test-case-generations/{requestId}/confirm' as const,
        {
          params: {
            path: { tenantId, projectId, id: requirementId, requestId },
            header: headers(key),
          },
          body,
        },
      ),
    z.object({
      requestId: z.uuid(),
      addedCaseIds: z.array(z.uuid()),
      updatedCaseIds: z.array(z.uuid()),
      retiredCaseIds: z.array(z.uuid()),
    }),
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
