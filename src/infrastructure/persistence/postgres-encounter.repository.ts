import { Inject, Injectable } from '@nestjs/common';
import type pg from 'pg';
import type { EncounterRecord, EncounterRecordRepository } from '../../application/ports.js';
import { PG_POOL } from './postgres.js';

interface EncounterRow {
  id: string;
  version_id: number;
  last_updated: Date;
  patient_id: string;
  ciphertext: string;
}

@Injectable()
export class PostgresEncounterRepository implements EncounterRecordRepository {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  async insert(record: EncounterRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO encounters (id, version_id, last_updated, patient_id, ciphertext)
       VALUES ($1, $2, $3, $4, $5)`,
      [record.id, record.versionId, record.lastUpdated, record.patientId, record.ciphertext],
    );
  }

  async listByPatient(patientId: string, limit: number): Promise<EncounterRecord[]> {
    const { rows } = await this.pool.query<EncounterRow>(
      `SELECT id, version_id, last_updated, patient_id, ciphertext
         FROM encounters WHERE patient_id = $1
        ORDER BY last_updated DESC LIMIT $2`,
      [patientId, limit],
    );
    return rows.map((row) => ({
      id: row.id,
      versionId: row.version_id,
      lastUpdated: row.last_updated,
      patientId: row.patient_id,
      ciphertext: row.ciphertext,
    }));
  }
}
