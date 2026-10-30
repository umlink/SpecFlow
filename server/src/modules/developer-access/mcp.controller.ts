import { DeveloperTasksService } from './developer-tasks.service.js';
import { updateMyTaskInput, completeMyTaskInput } from './developer-task.dto.js';
import { All, Controller, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { McpServer } from '@modelcontextprotocol/server';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import { z } from 'zod';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { RawResponse } from '../../common/decorators/raw-response.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Public } from '../identity/public.js';
import { DeveloperTokensService } from './developer-tokens.service.js';
import {
  DeveloperContextService,
  projectInput,
  myTasksInput,
  requirementsInput,
  requirementInput,
  taskInput,
} from './developer-context.service.js';

@ApiExcludeController()
@Controller('mcp')
export class McpController {
  constructor(
    private readonly tokens: DeveloperTokensService,
    private readonly context: DeveloperContextService,
    private readonly config: ConfigService,
    private readonly tasks: DeveloperTasksService,
  ) {}
  @All()
  @Public() // Separate organization PAT authentication below; never an anonymous business endpoint.
  @RawResponse()
  async handle(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    const appOrigin = this.config.get<string>('APP_ORIGIN') ?? 'http://127.0.0.1:5173';
    const allowedHost = new URL(appOrigin).hostname;
    let host: string;
    try {
      host = new URL('http://' + request.headers.host).hostname;
    } catch {
      throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
    }
    if (
      ![allowedHost, '127.0.0.1', 'localhost', '[::1]'].includes(host) ||
      (request.headers.origin !== undefined && request.headers.origin !== appOrigin)
    )
      throw new BusinessError(403, commonErrorCodes.FORBIDDEN, 'Invalid MCP origin or host.');
    const actor = await this.tokens
      .authenticate(request.headers.authorization)
      .catch((error: unknown) => {
        if (error instanceof BusinessError && error.getStatus() === 401)
          reply.header('WWW-Authenticate', 'Bearer realm="AIFlow MCP"');
        throw error;
      });
    // Stateless transport does not expose a persistent SSE channel or session deletion.
    if (request.method !== 'POST') {
      return reply
        .code(405)
        .header('Allow', 'POST')
        .send({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Method not allowed' } });
    }
    const controller = new AbortController();
    reply.raw.once('close', () => controller.abort());
    const server = new McpServer({ name: 'aiflow', version: '0.1.0' });
    const annotations = {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    };
    const result = async (projectId: string, action: () => Promise<unknown>) => {
      try {
        const data = z.json().parse({
          dataAsOf: new Date().toISOString(),
          data: await runHeavyQuery(actor.tenantId ?? '', action),
        });
        const text = JSON.stringify(data);
        if (Buffer.byteLength(text) > 1024 * 1024)
          throw new BusinessError(
            413,
            'CONTEXT_TOO_LARGE',
            'Choose fewer records or a smaller PRD.',
          );
        // Every call also revalidates after any cloud read or composed response.
        await this.tokens.authenticate(request.headers.authorization);
        await this.context.authorize(actor, projectId);
        return { content: [{ type: 'text' as const, text }] };
      } catch (error: unknown) {
        const detail =
          error instanceof BusinessError
            ? error.getResponse()
            : { code: 'DEPENDENCY_UNAVAILABLE', detail: 'Context could not be read.' };
        return {
          isError: true,
          content: [{ type: 'text' as const, text: JSON.stringify(detail) }],
        };
      }
    };
    const writeResult = async (action: () => Promise<unknown>) => {
      try {
        const data = z.json().parse({
          dataAsOf: new Date().toISOString(),
          data: await runHeavyQuery(actor.tenantId ?? '', action),
        });
        // The write service authorizes under locks through COMMIT. Do not turn a committed
        // result into a new authorization failure by checking again outside its transaction.
        return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
      } catch (error: unknown) {
        const detail =
          error instanceof BusinessError
            ? error.getResponse()
            : {
                code: 'DEPENDENCY_UNAVAILABLE',
                detail:
                  'Task write result is unknown. Read current state and retry only with the original idempotency key.',
              };
        return {
          isError: true,
          content: [{ type: 'text' as const, text: JSON.stringify(detail) }],
        };
      }
    };
    const writeAnnotations = {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    };
    server.registerTool(
      'update_my_task_state',
      {
        description:
          'Explicitly update a selected task assigned to the token owner. Only todo/in_progress/blocked are allowed; blocked requires a reason. Read task and requirement versions first. Do not call on mere context reads or automatically retry a changed version. Reuse the same idempotencyKey only for the identical request.',
        inputSchema: updateMyTaskInput,
        annotations: writeAnnotations,
      },
      (input) => writeResult(() => this.tasks.update(actor, input)),
    );
    server.registerTool(
      'complete_my_task',
      {
        description:
          'Mark a selected task assigned to the token owner done ONLY after showing this exact task, changes, actual checks (including failures/not-run), unverified items and sources, and receiving explicit user confirmation. A boolean confirmed field is not proof. Read current task/requirement/PRD content versions, preserve the original idempotencyKey on unknown results; changed context requires rereading and renewed confirmation. Returns current task, original appliedVersion, commentId and replayed; replay never applies a second change. Never claim failed/unrun checks passed.',
        inputSchema: completeMyTaskInput,
        annotations: writeAnnotations,
      },
      (input) => writeResult(() => this.tasks.complete(actor, input)),
    );
    server.registerTool(
      'get_project_context',
      {
        description:
          'Read a project in the token organization. Project membership is checked live.',
        inputSchema: projectInput,
        annotations,
      },
      (input) => result(input.projectId, () => this.context.project(actor, input)),
    );
    server.registerTool(
      'list_my_tasks',
      {
        description:
          'List only the token owner tasks; default active work excludes draft-parent todos and archived projects.',
        inputSchema: myTasksInput,
        annotations,
      },
      (input) => result(input.projectId, () => this.context.myTasks(actor, input)),
    );
    server.registerTool(
      'list_requirements',
      {
        description:
          'Page requirements by their own current iteration, including requirements without tasks.',
        inputSchema: requirementsInput,
        annotations,
      },
      (input) => result(input.projectId, () => this.context.listRequirements(actor, input)),
    );
    server.registerTool(
      'get_requirement_context',
      {
        description:
          'Read requirement and PRD metadata. Supply a PRD resourceId and contentRevision explicitly to read its full Markdown. Associated tasks use taskLimit and taskCursor for pagination; a first page is not the complete set.',
        inputSchema: requirementInput,
        annotations,
      },
      (input) =>
        result(input.projectId, () => this.context.requirement(actor, input, controller.signal)),
    );
    server.registerTool(
      'get_task_context',
      {
        description:
          'Read a task, requirement/PRD versions and allowed own-task actions before any explicit write.',
        inputSchema: taskInput,
        annotations,
      },
      (input) => result(input.projectId, () => this.context.task(actor, input, controller.signal)),
    );
    const transport = new NodeStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    reply.raw.once('close', () => {
      void server.close().catch(() => undefined);
    });
    await server.connect(transport);
    reply.hijack();
    reply.raw.setHeader('Cache-Control', 'private, no-store');
    try {
      await transport.handleRequest(request.raw, reply.raw, request.body);
    } catch {
      if (!reply.raw.headersSent) {
        reply.raw.writeHead(500, { 'Content-Type': 'application/json' });
        reply.raw.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32603, message: 'MCP request failed' },
          }),
        );
      } else reply.raw.destroy();
    }
  }
}
