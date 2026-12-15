import type { Prisma } from '@prisma/client';
import { z } from 'zod';

export const jobTypeSchema = z.enum([
  'due_reminder',
  'attachment_temp_cleanup',
  'attachment_delete_retry',
  'audit_retention_cleanup',
  'job_retention_cleanup',
  'idempotency_retention_cleanup',
  'requirement_change_notification',
  'requirement_webhook',
]);
export type JobType = z.infer<typeof jobTypeSchema>;

// Called only inside the final transaction. Revalidate live business scope here;
// never perform external network I/O in this callback.
export type JobCommit = (tx: Prisma.TransactionClient) => Promise<void>;

export interface JobHandler<T> {
  payload: z.ZodType<T>;
  execute: (
    payload: T,
    context: { id: string; runToken: string; signal: AbortSignal },
  ) => Promise<void | JobCommit>;
}

export interface RunnableJobHandler {
  run: (
    payload: unknown,
    context: { id: string; runToken: string; signal: AbortSignal },
  ) => Promise<void | JobCommit>;
}

export function jobHandler<T>(handler: JobHandler<T>): RunnableJobHandler {
  return { run: (payload, context) => handler.execute(handler.payload.parse(payload), context) };
}
