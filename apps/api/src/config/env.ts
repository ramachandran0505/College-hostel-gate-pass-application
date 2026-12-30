import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/chgps_dev'),
  CORS_ORIGIN: z.string().default('http://localhost:8081'),
  JWT_ACCESS_SECRET: z.string().min(16).default('dev-only-jwt-access-secret-change-in-production'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  QR_SIGNING_SECRET: z.string().min(16).default('dev-only-qr-signing-secret-change-in-production'),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${parsed.error.message}`);
  }

  if (parsed.data.NODE_ENV === 'production') {
    if (
      parsed.data.JWT_ACCESS_SECRET.startsWith('dev-only-') ||
      parsed.data.JWT_ACCESS_SECRET.length < 32
    ) {
      throw new Error('Production JWT_ACCESS_SECRET must be at least 32 random characters');
    }
    if (
      parsed.data.QR_SIGNING_SECRET.startsWith('dev-only-') ||
      parsed.data.QR_SIGNING_SECRET.length < 32
    ) {
      throw new Error('Production QR_SIGNING_SECRET must be at least 32 random characters');
    }
  }

  return parsed.data;
}

export const env = loadEnv();
