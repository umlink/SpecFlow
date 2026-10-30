import { applyDecorators, HttpCode, SerializeOptions } from '@nestjs/common';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import type { z } from 'zod';

type EndpointOptions = { operationId: string } & (
  { status: 200 | 201; response: z.ZodType } | { status: 204; response?: never }
);

/** Keep ordinary JSON/204 HTTP behavior and its exported contract in one declaration. */
export function ApiEndpoint(options: EndpointOptions): MethodDecorator {
  return applyDecorators(
    ApiOperation({ operationId: options.operationId }),
    HttpCode(options.status),
    ...(options.status === 204
      ? [ApiResponse({ status: 204 })]
      : [
          ApiResponse({ status: options.status, standardSchema: options.response }),
          SerializeOptions({ schema: options.response }),
        ]),
  );
}
