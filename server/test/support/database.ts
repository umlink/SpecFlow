import { PrismaClient } from '@prisma/client';

export function testDatabase(): PrismaClient {
  const value = process.env.TEST_DATABASE_URL;
  if (!value) throw new Error('TEST_DATABASE_URL is required for database integration tests.');
  const url = new URL(value);
  if (url.protocol !== 'mysql:' || !/^\/krflow_test(?:_[a-z0-9]+)?$/.test(url.pathname)) {
    throw new Error('Refusing database tests outside a dedicated krflow_test database.');
  }
  return new PrismaClient({
    datasourceUrl: value,
    transactionOptions: { maxWait: 5000, timeout: 15000 },
  });
}
