import { afterAll, describe, expect, it } from 'vitest';
import { Prisma, PrismaClient } from '@prisma/client';
import { BusinessError } from '../errors/business-error.js';
import { dbTransaction, isRetryableDbTransactionError } from './db-transaction.js';

const clients: PrismaClient[] = [];
function fault(code: string, native?: string | number) {
  return new Prisma.PrismaClientKnownRequestError('Injected engine error', {
    code,
    clientVersion: '6.19.3',
    ...(native === undefined ? {} : { meta: { code: native } }),
  });
}
// Fault injection only: clients stay disconnected; each invocation represents a new tx.
function database() {
  const transactions: Prisma.TransactionClient[] = [];
  return {
    transactions,
    async $transaction<T>(action: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
      const tx = new PrismaClient({
        datasourceUrl: 'mysql://test:test@127.0.0.1:3306/krflow_test',
      });
      clients.push(tx);
      transactions.push(tx);
      return action(tx);
    },
  };
}
afterAll(async () => {
  await Promise.all(clients.map((client) => client.$disconnect()));
});

describe('DB transaction retry policy (injected errors, no database)', () => {
  it('does not classify arbitrary error-shaped objects as Prisma conflicts', () => {
    expect(isRetryableDbTransactionError({ code: 'P2034' })).toBe(false);
    expect(isRetryableDbTransactionError({ code: 'P2010', meta: { code: '1213' } })).toBe(false);
  });
  it.each([fault('P2034'), fault('P2010', '1213'), fault('P2010', 1205)])(
    'reopens a transaction after a recoverable engine conflict',
    async (error) => {
      const db = database();
      let attempts = 0;
      const result = await dbTransaction(db, () => {
        attempts++;
        return attempts === 1 ? Promise.reject(error) : Promise.resolve('committed');
      });
      expect(result).toBe('committed');
      expect(attempts).toBe(2);
      expect(new Set(db.transactions).size).toBe(2);
    },
  );
  it('stops after two retries and preserves the final error', async () => {
    const db = database();
    const error = fault('P2010', '1213');
    await expect(dbTransaction(db, () => Promise.reject(error))).rejects.toBe(error);
    expect(db.transactions).toHaveLength(3);
    expect(new Set(db.transactions).size).toBe(3);
  });
  it.each([
    new BusinessError(409, 'VERSION_CONFLICT'),
    new BusinessError(409, 'STATE_CONFLICT'),
    new BusinessError(403, 'FORBIDDEN'),
    fault('P2002'),
    fault('P2003'),
    fault('P2028'),
    fault('P2010', '3024'),
    fault('P2010', '1317'),
    fault('P2010'),
    fault('P2002', '1213'),
    new Error('Unexpected transaction failure'),
  ])('does not retry business/unique/other errors', async (error) => {
    const db = database();
    expect(isRetryableDbTransactionError(error)).toBe(false);
    await expect(dbTransaction(db, () => Promise.reject(error))).rejects.toBe(error);
    expect(db.transactions).toHaveLength(1);
  });
  it('reruns callback authorization and stops when the fresh check rejects', async () => {
    const db = database();
    const checks: string[] = [];
    let permitted = true;
    const forbidden = new BusinessError(403, 'FORBIDDEN');
    await expect(
      dbTransaction(db, () => {
        checks.push(permitted ? 'allowed' : 'denied');
        if (!permitted) return Promise.reject(forbidden);
        permitted = false;
        return Promise.reject(fault('P2034'));
      }),
    ).rejects.toBe(forbidden);
    expect(checks).toEqual(['allowed', 'denied']);
    expect(db.transactions).toHaveLength(2);
  });
});
