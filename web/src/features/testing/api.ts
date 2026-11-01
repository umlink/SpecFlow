import { apiClient, idempotentWriteApi, readApi } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';
import { z } from 'zod';
import {
  basisSchema,
  clarificationListSchema,
  generationRequestSchema,
  generationSchema,
  mapSchema,
  runDetailSchema,
  runListSchema,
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
export function getTestCaseMap(
  tenantId: string,
  projectId: string,
  requirementId: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/test-case-map',
        {
          params: {
            path: { tenantId, projectId, id: requirementId },
            query: { requirementId, limit: 300 },
          },
          signal,
        },
      ),
    mapSchema,
  );
}
export type RunQuery = NonNullable<NonNullable<operations['listTestRuns']['parameters']>['query']>;
export function listRuns(
  tenantId: string,
  projectId: string,
  query: RunQuery,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/test-runs', {
        params: { path: { tenantId, projectId }, query },
        signal,
      }),
    runListSchema,
  );
}
export function getRun(tenantId: string, projectId: string, runId: string, signal: AbortSignal) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/test-runs/{runId}', {
        params: { path: { tenantId, projectId, runId } },
        signal,
      }),
    runDetailSchema,
  );
}
export type CreateRunBody =
  operations['createTestRun']['requestBody']['content']['application/json'];
export async function createRun(
  tenantId: string,
  projectId: string,
  requirementId: string,
  body: CreateRunBody,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/test-runs', {
        params: { path: { tenantId, projectId, id: requirementId }, header: headers(key) },
        body,
      }),
    z.object({ runId: z.uuid(), status: z.string() }),
  );
}
export async function startRun(
  tenantId: string,
  projectId: string,
  runId: string,
  version: number,
  key: string,
) {
  const result = await idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/test-runs/{runId}/start', {
        params: { path: { tenantId, projectId, runId }, header: headers(key) },
        body: { version },
      }),
    z.object({ version: z.number().int(), status: z.string() }),
  );
  return result;
}
export async function finishRun(
  tenantId: string,
  projectId: string,
  runId: string,
  version: number,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/test-runs/{runId}/finish', {
        params: { path: { tenantId, projectId, runId }, header: headers(key) },
        body: { version },
      }),
    z.object({ version: z.number().int(), status: z.string() }),
  );
}
export async function submitHumanResult(
  tenantId: string,
  projectId: string,
  runId: string,
  itemId: string,
  body: operations['submitHumanTestResult']['requestBody']['content']['application/json'],
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/test-runs/{runId}/items/{itemId}/human-result',
        { params: { path: { tenantId, projectId, runId, itemId }, header: headers(key) }, body },
      ),
    z.object({ status: z.string(), version: z.number().int() }),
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

export async function listClarifications(
  tenantId: string,
  projectId: string,
  caseId: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(
        '/api/tenants/{tenantId}/projects/{projectId}/test-cases/{caseId}/clarifications',
        {
          params: { path: { tenantId, projectId, caseId } },
          signal,
        },
      ),
    clarificationListSchema,
  );
}
export type ClarificationCreateBody =
  operations['createTestCaseClarification']['requestBody']['content']['application/json'];
export async function createClarification(
  tenantId: string,
  projectId: string,
  caseId: string,
  body: ClarificationCreateBody,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/test-cases/{caseId}/clarifications',
        {
          params: { path: { tenantId, projectId, caseId }, header: headers(key) },
          body,
        },
      ),
    z.object({ id: z.uuid(), caseId: z.uuid(), state: z.string() }),
  );
}
export type ClarificationResolveBody =
  operations['resolveTestCaseClarification']['requestBody']['content']['application/json'];
export async function resolveClarification(
  tenantId: string,
  projectId: string,
  caseId: string,
  issueId: string,
  body: ClarificationResolveBody,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/test-cases/{caseId}/clarifications/{issueId}/resolve',
        {
          params: { path: { tenantId, projectId, caseId, issueId }, header: headers(key) },
          body,
        },
      ),
    z.object({ caseClarityRevision: z.number().int(), clarification: z.unknown() }),
  );
}
