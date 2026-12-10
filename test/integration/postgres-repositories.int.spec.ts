import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DuplicateIdentifierError } from '../../src/domain/errors.js';
import { PostgresEncounterRepository } from '../../src/infrastructure/persistence/postgres-encounter.repository.js';
import { PostgresPatientRepository } from '../../src/infrastructure/persistence/postgres-patient.repository.js';

/** Runs against a real PostgreSQL when TEST_DATABASE_URL is set (CI service container). */
describe.skipIf(!process.env.TEST_DATABASE_URL)('PostgreSQL repositories (integration)', () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 2 });
    await pool.query('DROP TABLE IF EXISTS encounters, patient_identifier_index, patients CASCADE');
    await pool.query(
      await readFile(join(import.meta.dirname, '../../migrations/001_init.sql'), 'utf8'),
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  const patient = (indexes: string[]) => ({
    id: randomUUID(),
    versionId: 1,
    lastUpdated: new Date(),
    ciphertext: 'v1.iv.tag.ct',
    identifierIndexes: indexes,
  });

  it('inserts a patient with its blind indexes and finds it by either', async () => {
    const repo = new PostgresPatientRepository(pool);
    const record = patient(['idx-a', 'idx-b']);
    await repo.insert(record);

    expect((await repo.findById(record.id))?.ciphertext).toBe('v1.iv.tag.ct');
    expect((await repo.findByIdentifierIndex('idx-b'))?.id).toBe(record.id);
    expect(await repo.findByIdentifierIndex('nope')).toBeNull();
  });

  it('rolls back the whole insert when an identifier is already taken', async () => {
    const repo = new PostgresPatientRepository(pool);
    await repo.insert(patient(['idx-taken']));
    const clash = patient(['idx-free', 'idx-taken']);

    await expect(repo.insert(clash)).rejects.toBeInstanceOf(DuplicateIdentifierError);
    expect(await repo.findById(clash.id)).toBeNull();
    expect(await repo.findByIdentifierIndex('idx-free')).toBeNull();
  });

  it('lists encounters of a patient, newest first, with a limit', async () => {
    const patients = new PostgresPatientRepository(pool);
    const encounters = new PostgresEncounterRepository(pool);
    const owner = patient(['idx-owner']);
    await patients.insert(owner);

    for (const minutes of [0, 10, 5]) {
      await encounters.insert({
        id: randomUUID(),
        versionId: 1,
        lastUpdated: new Date(Date.UTC(2026, 10, 20, 12, minutes)),
        patientId: owner.id,
        ciphertext: `ct-${minutes}`,
      });
    }

    const listed = await encounters.listByPatient(owner.id, 2);
    expect(listed.map((e) => e.ciphertext)).toEqual(['ct-10', 'ct-5']);
  });
});
