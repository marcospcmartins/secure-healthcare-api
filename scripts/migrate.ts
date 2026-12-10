/** Minimal forward-only migration runner: applies migrations/*.sql once, in order. */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';

const dir = join(import.meta.dirname, '..', 'migrations');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
  );
  for (const file of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    const { rowCount } = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [
      file,
    ]);
    if (rowCount) continue;
    await client.query('BEGIN');
    await client.query(await readFile(join(dir, file), 'utf8'));
    await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
    await client.query('COMMIT');
    console.log(`applied ${file}`);
  }
} catch (error) {
  await client.query('ROLLBACK').catch(() => undefined);
  throw error;
} finally {
  await client.end();
}
