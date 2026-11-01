import { describe, expect, it, vi } from 'vitest';
import { lastValueFrom, of } from 'rxjs';
import type { CallHandler } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { RAW_RESPONSE } from '../decorators/raw-response.js';
import { CreatedStatusInterceptor } from './created-status.interceptor.js';

function context(method: string, statusCode: number) {
  const reply = { statusCode, status: vi.fn((status: number) => (reply.statusCode = status)) };
  const handler = () => undefined;
  const execution = new ExecutionContextHost([{ method }, reply], class TestController {}, handler);
  execution.setType('http');
  return { execution, handler, reply };
}

describe('CreatedStatusInterceptor', () => {
  it('normalizes only implicit POST 201 responses', async () => {
    const interceptor = new CreatedStatusInterceptor(new Reflector());
    const created = context('POST', 201);
    await lastValueFrom(
      interceptor.intercept(created.execution, { handle: () => of({}) } as CallHandler),
    );
    expect(created.reply.statusCode).toBe(200);

    for (const [method, status] of [
      ['GET', 201],
      ['POST', 202],
      ['POST', 204],
    ] as const) {
      const preserved = context(method, status);
      await lastValueFrom(
        interceptor.intercept(preserved.execution, { handle: () => of({}) } as CallHandler),
      );
      expect(preserved.reply.statusCode).toBe(status);
    }

    const raw = context('POST', 201);
    Reflect.defineMetadata(RAW_RESPONSE, true, raw.handler);
    await lastValueFrom(
      interceptor.intercept(raw.execution, { handle: () => of({}) } as CallHandler),
    );
    expect(raw.reply.statusCode).toBe(201);
  });
});
