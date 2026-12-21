import { isIP } from 'node:net';
import { z } from 'zod';

const httpUrl = z
  .string()
  .url()
  .refine((value) => /^https?:\/\//i.test(value));
const origin = httpUrl.refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.origin === value && !url.username && !url.password;
});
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
    DEFECT_PRIORITY_SQL_COMMAND: z.enum(['0', '1']).default('0'),
    PLATFORM_ADMIN_RECOVERY_REASON: z.string().trim().min(1).max(500).optional(),
    PLATFORM_ADMIN_EMAIL: z.string().email().optional(),
    PLATFORM_ADMIN_PASSWORD: z.string().min(8).max(128).optional(),
    PLATFORM_ADMIN_USERNAME: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[^@\s]+$/u)
      .optional(),
    QINIU_ACCESS_KEY: z.string().min(1).optional(),
    QINIU_SECRET_KEY: z.string().min(1).optional(),
    QINIU_BUCKET: z.string().min(1).optional(),
    QINIU_REGION: z.string().min(1).optional(),
    QINIU_PRIVATE_DOMAIN: httpUrl.optional(),
    JWT_ACCESS_SECRET: z.string().min(32).optional(),
    CSRF_SECRET: z.string().min(32).optional(),
    PROJECT_WEBHOOK_KEY: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .regex(/^[a-fA-F0-9]{64}$/)
        .optional(),
    ),
    APP_ORIGIN: origin.default('http://127.0.0.1:5173'),
    REQUIREMENT_PREVIEW_ORIGIN: z.preprocess(
      (value) => (value === '' ? undefined : value),
      origin.optional(),
    ),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
  })
  .superRefine((value, context) => {
    if (value.NODE_ENV !== 'production') return;
    for (const key of ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'CSRF_SECRET'] as const) {
      if (!value[key])
        context.addIssue({ code: 'custom', path: [key], message: 'Required in production.' });
    }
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
