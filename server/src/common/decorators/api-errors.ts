import { applyDecorators } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { problemSchema } from '../dto/problem.dto.js';

export function ApiErrors() {
  return applyDecorators(
    ...[400, 401, 403, 404, 409, 413, 415, 429, 500, 502, 503, 504].map((status) =>
      ApiResponse({
        status,
        description: 'Problem Details',
        standardSchema: problemSchema,
        ...(status === 429
          ? {
              headers: {
                'Retry-After': {
                  description:
                    'Seconds before explicitly retrying after a rate/capacity rejection.',
                  schema: { type: 'integer', minimum: 1 },
                },
              },
            }
          : {}),
      }),
    ),
  );
}
