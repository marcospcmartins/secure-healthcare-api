import type {
  AuditTrail,
  EncounterRecord,
  EncounterRecordRepository,
  PatientRecord,
  PatientRecordRepository,
  PhiAccessEntry,
} from '../../src/application/ports.js';
import { DuplicateIdentifierError } from '../../src/domain/errors.js';

export class InMemoryPatientRepository implements PatientRecordRepository {
  readonly rows = new Map<string, PatientRecord>();
  readonly indexes = new Map<string, string>();

  async insert(record: PatientRecord): Promise<void> {
    if (record.identifierIndexes.some((i) => this.indexes.has(i)))
      throw new DuplicateIdentifierError();
    this.rows.set(record.id, record);
    for (const index of record.identifierIndexes) this.indexes.set(index, record.id);
  }

  async findById(id: string): Promise<PatientRecord | null> {
    return this.rows.get(id) ?? null;
  }

  async findByIdentifierIndex(index: string): Promise<PatientRecord | null> {
    const id = this.indexes.get(index);
    return id ? (this.rows.get(id) ?? null) : null;
  }
}

export class InMemoryEncounterRepository implements EncounterRecordRepository {
  readonly rows: EncounterRecord[] = [];

  async insert(record: EncounterRecord): Promise<void> {
    this.rows.push(record);
  }

  async listByPatient(patientId: string, limit: number): Promise<EncounterRecord[]> {
    return this.rows
      .filter((r) => r.patientId === patientId)
      .sort((a, b) => b.lastUpdated.getTime() - a.lastUpdated.getTime())
      .slice(0, limit);
  }
}

export class RecordingAuditTrail implements AuditTrail {
  readonly entries: PhiAccessEntry[] = [];
  failing = false;

  async record(entry: PhiAccessEntry): Promise<void> {
    if (this.failing) {
      const { AuditUnavailableError } =
        await import('../../src/infrastructure/audit/audit-trails.js');
      throw new AuditUnavailableError('audit pipeline down');
    }
    this.entries.push(entry);
  }
}
