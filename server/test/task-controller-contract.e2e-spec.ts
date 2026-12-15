import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { createOpenApiDocument } from '../src/bootstrap/openapi.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import type { Actor } from '../src/modules/identity/actor.js';
import { TasksService } from '../src/modules/tasks/tasks.service.js';
import { WorkItemCommandsService } from '../src/modules/work-items/work-item-commands.service.js';
import { BusinessError } from '../src/common/errors/business-error.js';
import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { problemSchema, successEnvelopeSchema } from '../src/common/dto/problem.dto.js';
import { taskResponse, taskWriteResult } from '../src/modules/tasks/dto/tasks.dto.js';

const tenantId = '01900000-0000-7000-8000-000000000001';
const projectId = '01900000-0000-7000-8000-000000000002';
const id = '01900000-0000-7000-8000-00000000000a';
const actor: Actor = { userId: id, sessionId: id, tokenVersion: 0, tenantId, platformRole: 'none' };
const task = taskResponse.parse({
  id,
  projectId,
  code: 'FLOW-T-1',
  title: 'Task',
  priority: 'P2',
  status: 'todo',
  assignee: null,
  iterationId: null,
  version: 0,
  createdBy: { id, displayName: 'Contract fixture' },
  createdAt: '2026-10-30T00:00:00Z',
  updatedAt: '2026-10-30T00:00:00Z',
  requirementId: null,
  estimateHours: null,
  dueDate: null,
  descriptionMd: null,
  blockedReason: null,
});
const writeResult = taskWriteResult.parse({
  id: task.id,
  version: task.version,
  updatedAt: task.updatedAt,
  status: task.status,
  iterationId: task.iterationId,
  blockedReason: task.blockedReason,
});
const page = { items: [], total: 0, pageInfo: { nextCursor: null, hasMore: false } };
const tasks = {
  list: vi.fn(() => Promise.resolve(page)),
  get: vi.fn<() => Promise<unknown>>(() => Promise.resolve(task)),
  create: vi.fn(() => Promise.resolve(task)),
  patch: vi.fn(() => Promise.resolve(writeResult)),
  history: vi.fn(() => Promise.resolve(page)),
};
const commands = {
  remove: vi.fn(() => Promise.resolve()),
  taskState: vi.fn(() => Promise.resolve(writeResult)),
};
const base = `/api/tenants/${tenantId}/projects/${projectId}/tasks`;
const headers = { authorization: 'Bearer contract-fixture', 'idempotency-key': 'same-fixture-key' };

// Real controllers, global Guard/Pipe/Serializer/Filter and Fastify HTTP. Identity lookup
// and business services are stubs here; real authorization/persistence is tested separately.
describe('task declaration HTTP and OpenAPI contract', () => {
  let app: NestFastifyApplication;
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthService)
      .useValue({
        authenticate: (token: string) => {
          if (token !== 'contract-fixture') throw new BusinessError(401, 'AUTH_REQUIRED');
          return Promise.resolve(actor);
        },
      })
      .overrideProvider(TasksService)
      .useValue(tasks)
      .overrideProvider(WorkItemCommandsService)
      .useValue(commands)
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
      logger: false,
    });
    await setupApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    tasks.get.mockResolvedValue(task);
  });
  afterAll(async () => {
    await app?.close();
  });

  it('preserves task operation IDs, success schemas/statuses, auth and canonical idempotency header', () => {
    const document = createOpenApiDocument(app);
    const expected: Record<string, number> = {
      listTasks: 200,
      listChildTasks: 200,
      getTask: 200,
      createTask: 200,
      updateTask: 200,
      getTaskHistory: 200,
      deleteTask: 204,
      transitionTask: 200,
      cancelTask: 200,
      reopenTask: 200,
      getTaskTechnicalPlan: 200,
      saveTaskTechnicalPlan: 200,
    };
    const seen: string[] = [];
    let keys = 0;
    for (const [path, item] of Object.entries(document.paths)) {
      if (!path.startsWith('/api/tenants/{tenantId}/projects/{projectId}/tasks')) continue;
      for (const method of ['get', 'post', 'patch', 'delete'] as const) {
        const operation = item?.[method];
        if (!operation?.operationId) continue;
        seen.push(operation.operationId);
        const status = expected[operation.operationId];
        expect(status).toBeDefined();
        expect(Object.keys(operation.responses).filter((s) => Number(s) < 400)).toEqual([
          String(status),
        ]);
        expect(operation.security).toEqual([{ bearer: [] }]);
        expect(operation.tags).toEqual([
          path.endsWith('/technical-plan') ? 'task-technical-plans' : 'tasks',
        ]);
        const params = (operation.parameters ?? []).flatMap((param) =>
          '$ref' in param ? [] : [param],
        );
        for (const param of params.filter((p) => p.in === 'path')) {
          const schema = z
            .object({ type: z.literal('string'), format: z.literal('uuid'), pattern: z.string() })
            .parse(param.schema);
          expect(schema.pattern).toContain('-7');
        }
        const key = params.filter(
          (p) => p.in === 'header' && p.name.toLowerCase() === 'idempotency-key',
        );
        if (
          [
            'createTask',
            'deleteTask',
            'transitionTask',
            'cancelTask',
            'reopenTask',
            'saveTaskTechnicalPlan',
          ].includes(operation.operationId)
        ) {
          keys++;
          expect(key).toHaveLength(1);
          expect(key[0]).toMatchObject({
            name: 'idempotency-key',
            required: true,
            schema: { type: 'string', minLength: 1, maxLength: 64 },
          });
        } else expect(key).toEqual([]);
        expect(operation.responses['400']).toMatchObject({
          content: { 'application/json': { schema: { $ref: '#/components/schemas/Problem' } } },
        });
        expect(operation.responses['429']).toMatchObject({
          headers: { 'Retry-After': { schema: { type: 'integer', minimum: 1 } } },
        });
        if (status === 204) expect(operation.responses['204']).not.toHaveProperty('content');
      }
    }
    expect(seen.sort()).toEqual(Object.keys(expected).sort());
    expect(keys).toBe(6);
    expect(document.components?.schemas?.Problem).toMatchObject({
      type: 'object',
      additionalProperties: false,
    });
  });
  it('keeps Guard before input validation and delegates nothing for an anonymous call', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/tenants/bad/projects/bad/tasks' });
    expect(r.statusCode).toBe(401);
    expect(problemSchema.parse(r.json<unknown>()).code).toBe(errorCodeNumbers.AUTH_REQUIRED);
    expect(tasks.list).not.toHaveBeenCalled();
  });
  it.each(['not-a-uuid', '01900000-0000-4000-8000-00000000000a'])(
    'rejects invalid/v4 task paths with field validation: %s',
    async (invalid) => {
      const r = await app.inject({ method: 'GET', url: `${base}/${invalid}`, headers });
      expect(r.statusCode).toBe(400);
      expect(problemSchema.parse(r.json<unknown>())).toMatchObject({
        code: errorCodeNumbers.FIELD_VALIDATION,
        errors: [{ path: 'id' }],
      });
      expect(tasks.get).not.toHaveBeenCalled();
    },
  );
  it('validates both project scope IDs and retains case-insensitive valid UUID v7 behavior', async () => {
    const invalid = await app.inject({
      method: 'GET',
      url: `/api/tenants/bad/projects/bad/tasks`,
      headers,
    });
    expect(invalid.statusCode).toBe(400);
    const problem = problemSchema.parse(invalid.json<unknown>());
    expect(problem.errors?.map((e) => e.path).sort()).toEqual(['projectId', 'tenantId']);
    const upper = await app.inject({ method: 'GET', url: `${base}/${id.toUpperCase()}`, headers });
    expect(upper.statusCode).toBe(200);
    expect(tasks.get).toHaveBeenCalledWith(actor, tenantId, projectId, id.toUpperCase());
  });
  it('keeps native Body/Query validation and transformations before service calls', async () => {
    const invalidBody = await app.inject({
      method: 'POST',
      url: base,
      headers,
      payload: { title: '', tenantId },
    });
    expect(invalidBody.statusCode).toBe(400);
    expect(tasks.create).not.toHaveBeenCalled();
    const invalidQuery = await app.inject({ method: 'GET', url: `${base}?unexpected=1`, headers });
    expect(invalidQuery.statusCode).toBe(400);
    expect(tasks.list).not.toHaveBeenCalled();
    const list = await app.inject({
      method: 'GET',
      url: `${base}?limit=5&unassigned=true`,
      headers,
    });
    expect(list.statusCode).toBe(200);
    expect(tasks.list).toHaveBeenCalledWith(actor, tenantId, projectId, {
      limit: 5,
      unassigned: true,
    });
  });
  it('returns 200 on create and 200 on state actions while preserving body, scope and key', async () => {
    const created = await app.inject({
      method: 'POST',
      url: base,
      headers,
      payload: { title: '  Task  ' },
    });
    expect(created.statusCode).toBe(200);
    expect(successEnvelopeSchema(taskResponse).parse(created.json<unknown>()).data).toEqual(task);
    expect(tasks.create).toHaveBeenCalledWith(
      actor,
      tenantId,
      projectId,
      { title: 'Task', priority: 'P2', attachments: { mountIds: [] } },
      headers['idempotency-key'],
    );
    for (const [action, body] of [
      ['transition', { version: 0, to: 'in_progress' }],
      ['cancel', { version: 0, confirm: true }],
      ['reopen', { version: 0, confirm: true }],
    ] as const) {
      const r = await app.inject({
        method: 'POST',
        url: `${base}/${id}/${action}`,
        headers,
        payload: body,
      });
      expect(r.statusCode).toBe(200);
      expect(commands.taskState).toHaveBeenLastCalledWith(
        actor,
        tenantId,
        projectId,
        id,
        action,
        body,
        headers['idempotency-key'],
      );
    }
  });
  it('returns empty 204 on delete and keeps schema enforcement for successful JSON responses', async () => {
    const deleted = await app.inject({ method: 'DELETE', url: `${base}/${id}?version=0`, headers });
    expect(deleted.statusCode).toBe(204);
    expect(deleted.body).toBe('');
    expect(commands.remove).toHaveBeenCalledWith(
      actor,
      tenantId,
      projectId,
      id,
      'task',
      0,
      headers['idempotency-key'],
    );
    tasks.get.mockResolvedValueOnce({ ...task, privateField: 'MUST_NOT_LEAK' });
    const invalid = await app.inject({ method: 'GET', url: `${base}/${id}`, headers });
    expect(invalid.statusCode).toBe(500);
    expect(problemSchema.parse(invalid.json<unknown>()).success).toBe(false);
    expect(invalid.body).not.toContain('MUST_NOT_LEAK');
  });
});
