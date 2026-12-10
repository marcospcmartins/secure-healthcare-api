import pg from 'pg';

export const PG_POOL = Symbol('PG_POOL');

export function createPool(connectionString: string | undefined, ssl: boolean): pg.Pool {
  return new pg.Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    // RDS enforces TLS (rds.force_ssl); verify the server certificate in production.
    ssl: ssl ? { rejectUnauthorized: true } : undefined,
  });
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505'
  );
}
