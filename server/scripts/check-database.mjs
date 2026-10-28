import { PrismaClient } from '@prisma/client';
import { z } from 'zod';

const count = z.union([z.number(), z.bigint()]).transform(Number);
const serverSchema = z
  .array(
    z.object({
      version: z.string(),
      databaseName: z.string(),
      charset: z.string(),
      collation: z.string(),
      ngramTokenSize: count,
    }),
  )
  .length(1);
const tableSchema = z.array(z.object({ name: z.string() }));
const client = new PrismaClient();
try {
  const metadata = serverSchema.parse(
    await client.$queryRaw`
    SELECT VERSION() AS version, DATABASE() AS databaseName,
      @@character_set_server AS charset, @@collation_server AS collation,
      @@ngram_token_size AS ngramTokenSize
  `,
  );
  const tables = tableSchema.parse(
    await client.$queryRaw`
    SELECT TABLE_NAME AS name FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'
    ORDER BY TABLE_NAME
  `,
  );
  console.log(
    JSON.stringify(
      {
        connected: true,
        server: metadata[0],
        tableCount: tables.length,
        tables: tables.map((table) => table.name),
      },
      null,
      2,
    ),
  );
} catch (error) {
  // Prisma messages may include connection details; print only a stable error code.
  const code =
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^P\d{4}$/.test(error.code)
      ? error.code
      : 'DATABASE_CHECK_FAILED';
  console.error(JSON.stringify({ connected: false, code }));
  process.exitCode = 1;
} finally {
  await client.$disconnect();
}
