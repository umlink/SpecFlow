import { isIP } from 'node:net';
import { z } from 'zod';
import { aiModelLimitSchema } from './ai-model-limits.js';

const encryptionKey = z
  .string()
  .refine(
    (value) => /^[A-Za-z0-9+/]{43}=$/.test(value) && Buffer.from(value, 'base64').length === 32,
    'Expected a base64 encoded 32 byte key.',
  );
const origin = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value);
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      url.origin === value &&
      !url.username &&
      !url.password
    );
  });
function jsonSetting(schema: z.ZodType) {
  return z
    .string()
    .refine((value) => {
      try {
        const parsed: unknown = JSON.parse(value);
        return schema.safeParse(parsed).success;
      } catch {
        return false;
      }
    }, 'Invalid JSON configuration.')
    .optional();
}

const trustedProxySchema = z
  .array(
    z.string().refine((value) => {
      const [address, mask, ...extra] = value.split('/');
      if (!address || extra.length) return false;
      const family = isIP(address);
      if (!family) return false;
      return (
        mask === undefined ||
        (/^(0|[1-9]\d*)$/.test(mask) && Number(mask) <= (family === 4 ? 32 : 128))
      );
    }),
  )
  .max(32);
export const environmentSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().min(1).default('127.0.0.1'),
    TRUST_PROXY_CIDRS: z
      .string()
      .default('[]')
      .transform((value, context) => {
        try {
          const parsed: unknown = JSON.parse(value);
          return trustedProxySchema.parse(parsed);
        } catch {
          context.addIssue({ code: 'custom', message: 'Invalid trusted proxy CIDRs.' });
          return z.NEVER;
        }
      }),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z.string().url().startsWith('mysql://').optional(),
    PLATFORM_ADMIN_RECOVERY_REASON: z.string().trim().min(1).max(500).optional(),
    PLATFORM_ADMIN_EMAIL: z.string().email().optional(),
    PLATFORM_ADMIN_PASSWORD: z.string().min(8).max(128).optional(),
    PLATFORM_ADMIN_USERNAME: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[^@\s]+$/u)
      .optional(),
    AI_ENCRYPTION_KEY: encryptionKey.optional(),
    AI_ENCRYPTION_KEY_VERSION: z.coerce.number().int().positive().default(1),
    AI_PREVIOUS_ENCRYPTION_KEYS_JSON: jsonSetting(
      z.record(z.string().regex(/^[1-9]\d*$/), encryptionKey),
    ),
    AI_ALLOWED_ORIGINS: jsonSetting(z.array(origin)),
    AI_MODEL_LIMITS_JSON: jsonSetting(z.array(aiModelLimitSchema)),
    QINIU_ACCESS_KEY: z.string().min(1).optional(),
    QINIU_SECRET_KEY: z.string().min(1).optional(),
    QINIU_BUCKET: z.string().min(1).optional(),
    QINIU_REGION: z.string().min(1).optional(),
    QINIU_PRIVATE_DOMAIN: z.string().url().startsWith('https://').optional(),
    JWT_ACCESS_SECRET: z.string().min(32).optional(),
    CSRF_SECRET: z.string().min(32).optional(),
    APP_ORIGIN: z.string().url().default('http://127.0.0.1:5173'),
    REQUIREMENT_PREVIEW_ORIGIN: z.preprocess(
      (value) => (value === '' ? undefined : value),
      origin.optional(),
    ),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
  })
  .superRefine((value, context) => {
    if (
      value.REQUIREMENT_PREVIEW_ORIGIN &&
      (value.REQUIREMENT_PREVIEW_ORIGIN === new URL(value.APP_ORIGIN).origin ||
        (value.NODE_ENV === 'production' &&
          !value.REQUIREMENT_PREVIEW_ORIGIN.startsWith('https://')))
    )
      context.addIssue({
        code: 'custom',
        path: ['REQUIREMENT_PREVIEW_ORIGIN'],
        message: 'Separate HTTPS preview origin required.',
      });
    if (value.NODE_ENV !== 'production') return;
    if (value.AI_ALLOWED_ORIGINS) {
      const allowedOrigins = z.array(origin).parse(JSON.parse(value.AI_ALLOWED_ORIGINS));
      if (allowedOrigins.some((allowedOrigin) => new URL(allowedOrigin).protocol !== 'https:')) {
        context.addIssue({
          code: 'custom',
          path: ['AI_ALLOWED_ORIGINS'],
          message: 'HTTPS AI origins are required in production.',
        });
      }
    }
    for (const key of ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'CSRF_SECRET'] as const) {
      if (!value[key])
        context.addIssue({ code: 'custom', path: [key], message: 'Required in production.' });
    }
    if (new URL(value.APP_ORIGIN).protocol !== 'https:')
      context.addIssue({
        code: 'custom',
        path: ['APP_ORIGIN'],
        message: 'HTTPS is required in production.',
      });
  });

export type Environment = z.infer<typeof environmentSchema>;

export function validateEnvironment(input: unknown): Environment {
  const result = environmentSchema.safeParse(input);
  if (!result.success) {
    // Configuration values can contain credentials; report only invalid field names.
    const fields = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error('Invalid environment configuration: ' + fields);
  }
  return result.data;
}
