import { z } from 'zod';

const hmacClientsSchema = z
  .string()
  .default('[]')
  .transform((raw) => JSON.parse(raw) as unknown)
  .pipe(
    z.array(
      z.object({
        id: z.string().min(1),
        secret: z
          .string()
          .refine((s) => Buffer.from(s, 'base64').length >= 32, 'secret must be >= 32 bytes'),
        scopes: z.array(z.string()),
      }),
    ),
  );

const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(3000),
    TRUST_PROXY: z.stringbool().default(false),
    /** Optional: without it, node-postgres reads PGHOST/PGUSER/PGPASSWORD/PGDATABASE (used on ECS). */
    DATABASE_URL: z.string().optional(),
    DATABASE_SSL: z.stringbool().default(false),

    JWT_ISSUER: z.string(),
    JWT_AUDIENCE: z.string(),
    JWT_JWKS_URL: z.url().optional(),
    JWT_PUBLIC_KEY: z.string().optional(),
    JWT_PUBLIC_KEY_ALG: z.enum(['RS256', 'ES256']).default('RS256'),

    HMAC_CLIENTS: hmacClientsSchema,

    PHI_ENCRYPTION_KEYS: z.string().min(1),
    PHI_ACTIVE_KEY_VERSION: z.string().min(1),
    BLIND_INDEX_KEY: z.string().min(1),

    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
    RATE_LIMIT_WINDOW: z.string().default('1 minute'),

    AUDIT_PIPELINE_URL: z.url().optional(),
    AUDIT_TENANT_ID: z.string().default('healthcare-api'),
  })
  .refine((env) => env.JWT_JWKS_URL || env.JWT_PUBLIC_KEY, {
    message: 'set JWT_JWKS_URL or JWT_PUBLIC_KEY',
  });

export type Env = z.infer<typeof envSchema>;

/** Fails fast at startup: a security service must not boot with a half-valid configuration. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return envSchema.parse(source);
}
