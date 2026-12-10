import { Inject, Injectable } from '@nestjs/common';
import type pg from 'pg';
import type { PatientRecord, PatientRecordRepository } from '../../application/ports.js';
import { DuplicateIdentifierError } from '../../domain/errors.js';
import { PG_POOL, isUniqueViolation } from './postgres.js';

interface PatientRow {
  id: string;
  version_id: number;
  last_updated: Date;
  ciphertext: string;
}

@Injectable()
export class PostgresPatientRepository implements PatientRecordRepository {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  async insert(record: PatientRecord): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'INSERT INTO patients (id, version_id, last_updated, ciphertext) VALUES ($1, $2, $3, $4)',
        [record.id, record.versionId, record.lastUpdated, record.ciphertext],
      );
      for (const index of record.identifierIndexes) {
        await client.query(
          'INSERT INTO patient_identifier_index (blind_index, patient_id) VALUES ($1, $2)',
          [index, record.id],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      if (isUniqueViolation(error)) throw new DuplicateIdentifierError();
      throw error;
    } finally {
      client.release();
    }
  }

  async findById(id: string): Promise<PatientRecord | null> {
    const { rows } = await this.pool.query<PatientRow>(
      'SELECT id, version_id, last_updated, ciphertext FROM patients WHERE id = $1',
      [id],
    );
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async findByIdentifierIndex(index: string): Promise<PatientRecord | null> {
    const { rows } = await this.pool.query<PatientRow>(
      `SELECT p.id, p.version_id, p.last_updated, p.ciphertext
         FROM patient_identifier_index i JOIN patients p ON p.id = i.patient_id
        WHERE i.blind_index = $1`,
      [index],
    );
    return rows[0] ? toRecord(rows[0]) : null;
  }
}

/** identifierIndexes are write-only from the application's point of view. */
function toRecord(row: PatientRow): PatientRecord {
  return {
    id: row.id,
    versionId: row.version_id,
    lastUpdated: row.last_updated,
    ciphertext: row.ciphertext,
    identifierIndexes: [],
  };
}
