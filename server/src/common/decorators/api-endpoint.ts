import { applyDecorators, HttpCode, SerializeOptions } from '@nestjs/common';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import type { z } from 'zod';
import type { ApiOperationOptions, ApiResponseOptions } from '@nestjs/swagger';

type OperationOptions = Pick<ApiOperationOptions, 'summary' | 'description' | 'security'> & {
  operationId: string;
};
type EndpointOptions = OperationOptions & { responseDescription?: string } & (
    | { status: 200 | 201; response: z.ZodType; serialize?: z.ZodType }
    | { status: 204; response?: never; serialize?: never }
  );

/** Keep ordinary JSON/204 HTTP behavior and its exported contract in one declaration. */
export function ApiEndpoint(options: EndpointOptions): MethodDecorator {
  const { operationId, summary, description, security } = options;
  return applyDecorators(
    ApiOperation({
      operationId,
      ...(summary === undefined ? {} : { summary }),
      ...(description === undefined ? {} : { description }),
      ...(security === undefined ? {} : { security }),
    }),
    HttpCode(options.status),
    ...(options.status === 204
      ? [ApiResponse({ status: 204, description: options.responseDescription })]
      : [
          ApiResponse({
            status: options.status,
            standardSchema: options.response,
            description: options.responseDescription,
          }),
          SerializeOptions({ schema: options.serialize ?? options.response }),
        ]),
  );
}

/** Streams/files/native reply handlers retain ownership of serialization and content. */
export function ApiRawEndpoint(
  options: OperationOptions & { status: 200; response: Omit<ApiResponseOptions, 'status'> },
): MethodDecorator {
  const { status, response, ...operation } = options;
  return applyDecorators(
    ApiOperation(operation),
    HttpCode(status),
    ApiResponse({ ...response, status }),
  );
}
