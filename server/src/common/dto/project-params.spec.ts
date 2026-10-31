import { describe, expect, it } from 'vitest';
import { ParseUUIDPipe } from '@nestjs/common';
import { z } from 'zod';
import { uuidPathSchema, uuidV7PathSchema } from './project-params.dto.js';

const samples = [
  ...Array.from({ length: 8 }, (_, i) => `abcdef01-abcd-${i + 1}abc-8abc-abcdef012345`),
  '00000000-0000-0000-0000-000000000000',
  'ffffffff-ffff-ffff-ffff-ffffffffffff',
  'fFfFfFfF-fFfF-fFfF-fFfF-fFfFfFfFfFfF',
  '',
  'not-an-id',
  'abcdef01-abcd-0abc-8abc-abcdef012345',
  'abcdef01-abcd-9abc-8abc-abcdef012345',
  'abcdef01-abcd-7abc-7abc-abcdef012345',
  'abcdef01-abcd-7abc-cabc-abcdef012345',
  'abcdef01-abcd-7abc-8abc-abcdef012345\n',
].flatMap((id) => [id, id.toUpperCase()]);

describe('path UUID compatibility with native Nest pipes', () => {
  it.each([
    { schema: uuidPathSchema, pipe: new ParseUUIDPipe(), name: 'unrestricted' },
    { schema: uuidV7PathSchema, pipe: new ParseUUIDPipe({ version: '7' }), name: 'v7' },
  ])('retains accepted values and original casing for $name', async ({ schema, pipe }) => {
    for (const value of samples) {
      const accepted = await pipe.transform(value, { type: 'param' }).then(
        () => true,
        () => false,
      );
      const result = schema.safeParse(value);
      expect(result.success, value).toBe(accepted);
      if (result.success) expect(result.data).toBe(value);
    }
  });

  it('exports Max UUID case compatibility in the OpenAPI pattern without regex flags', () => {
    const json = z.toJSONSchema(uuidPathSchema, { target: 'openapi-3.0' });
    const alternatives = z
      .object({ anyOf: z.array(z.object({ pattern: z.string() })) })
      .parse(json);
    for (const value of samples) {
      expect(
        alternatives.anyOf.some(({ pattern }) => new RegExp(pattern).test(value)),
        value,
      ).toBe(uuidPathSchema.safeParse(value).success);
    }
  });
});
