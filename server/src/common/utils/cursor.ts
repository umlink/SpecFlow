import { commonErrorCodes } from '../errors/error-codes.js';
import { z } from 'zod';
import { BusinessError } from '../errors/business-error.js';
import { requestHash } from './idempotency.js';
const cursorSchema = z.strictObject({
  binding: z.string().length(64),
  at: z.iso.datetime(),
  id: z.uuid(),
});
export type CursorPosition = { at: Date; id: string };
// The cursor binds paging position to the SAME authorized dataset and stable sort.
// It conveys no authority: every page independently authorizes its own scope.
export function decodeCursor(value: string | undefined, binding: unknown): CursorPosition | null {
  if (!value) return null;
  try {
    if (value.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid cursor');
    const parsed: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    const data = cursorSchema.parse(parsed);
    if (data.binding !== requestHash(binding)) throw new Error('Cursor scope differs');
    return { at: new Date(data.at), id: data.id };
  } catch {
    throw new BusinessError(
      400,
      commonErrorCodes.FIELD_VALIDATION,
      'Invalid cursor for this query.',
    );
  }
}
export function encodeCursor(position: CursorPosition, binding: unknown): string {
  return Buffer.from(
    JSON.stringify({
      binding: requestHash(binding),
      at: position.at.toISOString(),
      id: position.id,
    }),
  ).toString('base64url');
}
