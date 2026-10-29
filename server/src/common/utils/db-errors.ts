import { Prisma } from '@prisma/client';
import { z } from 'zod';

const nativeCodeSchema = z.object({ code: z.union([z.string(), z.number()]).transform(String) });

export function nativeDbErrorCode(error: unknown): string | undefined {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return undefined;
  const parsed = nativeCodeSchema.safeParse(error.meta);
  return parsed.success ? parsed.data.code : undefined;
}

export function isDbQueryTimeout(error: unknown): boolean {
  const code = nativeDbErrorCode(error);
  return code === '3024' || code === '1317';
}
