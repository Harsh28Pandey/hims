import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const DEV_ACCESS_DEFAULT = 'hims-dev-access-secret-minimum-32-characters';
const DEV_REFRESH_DEFAULT = 'hims-dev-refresh-secret-minimum-32-characters';
const DEV_CRON_DEFAULT = 'hims-local-dev-cron-secret-change-in-production';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(5000),
    DATABASE_URL: z.string().min(1),
    DIRECT_URL: z.string().min(1).optional(),
    JWT_ACCESS_SECRET: z.string().min(16).default(DEV_ACCESS_DEFAULT),
    JWT_REFRESH_SECRET: z.string().min(16).default(DEV_REFRESH_DEFAULT),
    JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
    JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(7),
    COOKIE_SECURE: z.string().optional(),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(14).default(10),
    CORS_ORIGIN: z
      .string()
      .default('http://localhost:5173,http://localhost:3000,http://localhost'),
    CLIENT_URL: z.string().optional(),
    DEMO_MODE: z
      .string()
      .optional()
      .transform((v) => v === 'true'),
    DEMO_USER_PASSWORD: z.string().optional(),
    DEMO_PASSWORD: z.string().optional(),
    CRON_SECRET: z.string().min(16).default(DEV_CRON_DEFAULT)
  })
  .superRefine((val, ctx) => {
    if (val.NODE_ENV === 'production') {
      if (!val.DIRECT_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DIRECT_URL'],
          message: 'DIRECT_URL is required in production'
        });
      }
      if (val.JWT_ACCESS_SECRET === DEV_ACCESS_DEFAULT || val.JWT_ACCESS_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_ACCESS_SECRET'],
          message: 'Production JWT_ACCESS_SECRET must be a strong secret of at least 32 characters'
        });
      }
      if (val.JWT_REFRESH_SECRET === DEV_REFRESH_DEFAULT || val.JWT_REFRESH_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_REFRESH_SECRET'],
          message: 'Production JWT_REFRESH_SECRET must be a strong secret of at least 32 characters'
        });
      }
      if (val.CRON_SECRET === DEV_CRON_DEFAULT || val.CRON_SECRET.length < 16) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CRON_SECRET'],
          message: 'Production CRON_SECRET must be a strong secret of at least 16 characters'
        });
      }
    }
  });

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid environment variables: ${JSON.stringify(parsed.error.issues)}`);
}

const corsOriginSet = new Set<string>(
  [
    ...parsed.data.CORS_ORIGIN.split(','),
    ...(parsed.data.CLIENT_URL ? parsed.data.CLIENT_URL.split(',') : [])
  ]
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

const cookieSecure =
  parsed.data.COOKIE_SECURE !== undefined
    ? parsed.data.COOKIE_SECURE === 'true'
    : parsed.data.NODE_ENV === 'production';

export const env = {
  ...parsed.data,
  DIRECT_URL: parsed.data.DIRECT_URL || parsed.data.DATABASE_URL,
  COOKIE_SECURE: cookieSecure,
  DEMO_USER_PASSWORD: parsed.data.DEMO_USER_PASSWORD || parsed.data.DEMO_PASSWORD || 'DemoPass@2026!',
  corsOrigins: Array.from(corsOriginSet)
};
