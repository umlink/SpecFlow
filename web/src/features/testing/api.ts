import { apiClient, idempotentWriteApi, readApi } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';
import { z } from 'zod';
import {
  basisSchema,
  generationRequestSchema,
  generationSchema,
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
export function getTestBasis(
  tenantId: string,
  projectId: string,
  requirementId: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/test-basis', {
        params: { path: { tenantId, projectId, id: requirementId } },
        signal,
      }),
    basisSchema,
  );
}
export type TestCaseCreateBody =
  operations['createTestCase']['requestBody']['content']['application/json'];
export type TestCasePatchBody =
  operations['updateTestCase']['requestBody']['content']['application/json'];
export type TestCaseActionBody =
  operations['retireTestCase']['requestBody']['content']['application/json'];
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

export type BasisConfirmationBody =
  operations['confirmTestBasis']['requestBody']['content']['application/json'];
export async function confirmTestBasis(
  tenantId: string,
  projectId: string,
  requirementId: string,
  body: BasisConfirmationBody,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/test-basis-confirmations',
        {
          params: { path: { tenantId, projectId, id: requirementId }, header: headers(key) },
          body,
        },
      ),
    z.object({
      basisId: z.uuid(),
      seq: z.number().int(),
      basisHash: z.string(),
      testingRevision: z.number().int(),
    }),
  );
}

export type GenerationStartBody =
  operations['startTestCaseGeneration']['requestBody']['content']['application/json'];
export type GenerationConfirmBody =
  operations['confirmTestCaseGeneration']['requestBody']['content']['application/json'];
export async function startGeneration(
  tenantId: string,
  projectId: string,
  requirementId: string,
  body: GenerationStartBody,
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
export async function getGeneration(
  tenantId: string,
  projectId: string,
  requirementId: string,
  requestId: string,
  signal?: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/test-case-generations/{requestId}',
        {
          params: { path: { tenantId, projectId, id: requirementId, requestId } },
          signal,
        },
      ),
    generationRequestSchema,
  );
}
export async function confirmGeneration(
  tenantId: string,
  projectId: string,
  requirementId: string,
  body: GenerationConfirmBody,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/test-case-generations/{requestId}/confirm' as const,
        {
          params: {
            path: { tenantId, projectId, id: requirementId, requestId: body.requestId },
            header: headers(key),
          },
          body,
        },
      ),
    z.object({
      requestId: z.uuid(),
      basisId: z.uuid(),
      testingRevision: z.number().int(),
      addedCaseIds: z.array(z.uuid()),
      updatedCaseIds: z.array(z.uuid()),
      retiredCaseIds: z.array(z.uuid()),
      reusedCaseIds: z.array(z.uuid()),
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
