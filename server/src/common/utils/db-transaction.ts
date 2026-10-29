import { Prisma } from '@prisma/client';
import { nativeDbErrorCode } from './db-errors.js';

type TransactionOptions = {
  maxWait?: number;
  timeout?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
};
type Database = {
  $transaction<T>(
    action: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: TransactionOptions,
  ): Promise<T>;
};

export function isRetryableDbTransactionError(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === 'P2034') return true;
  if (error.code !== 'P2010') return false;
  const native = nativeDbErrorCode(error);
  return native === '1213' || native === '1205';
}

/** DB-only callbacks: each retry opens a new transaction and must recheck authorization/state. */
export async function dbTransaction<T>(
  db: Database,
  action: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(action, options);
    } catch (error) {
      if (attempt >= 2 || !isRetryableDbTransactionError(error)) throw error;
    }
  }
}
