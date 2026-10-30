import { ApiHeader } from '@nestjs/swagger';

/** Documentation only. Ownership, payload binding and atomic replay remain in the service. */
export const ApiIdempotencyHeader = () =>
  ApiHeader({
    name: 'idempotency-key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[\\x21-\\x7e]{1,64}$' },
  });
