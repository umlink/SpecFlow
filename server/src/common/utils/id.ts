import { Prisma } from '@prisma/client';
import { v7 } from 'uuid';

export const newId = (): string => v7();

// One UUIDv7 seed per set operation, with deterministic independent 72-bit hashes
// for each subject. This keeps event insertion in MySQL instead of loading 200k IDs.
export function setEventId(seed: string, subject: Prisma.Sql) {
  const hash = Prisma.sql`SHA2(CONCAT(${seed},${subject}),256)`;
  return Prisma.sql`CONCAT(${seed.slice(0, 15)},SUBSTRING(${hash},1,3),'-8',SUBSTRING(${hash},4,3),'-',SUBSTRING(${hash},7,12))`;
}
