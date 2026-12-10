import { Inject, Injectable } from '@nestjs/common';
import { ResourceNotFoundError } from '../domain/errors.js';
import { patientInputSchema, type PatientInput, type PatientResource } from '../domain/fhir.js';
import { validate } from '../domain/validate.js';
import {
  AUDIT_TRAIL,
  CLOCK,
  ID_GENERATOR,
  PATIENT_RECORDS,
  PHI_CIPHER,
  type AuditTrail,
  type Clock,
  type IdGenerator,
  type PatientRecord,
  type PatientRecordRepository,
  type PhiCipher,
  type Principal,
} from './ports.js';

/** Normalizes an identifier before hashing, so "123.456.789-00" and "12345678900" match. */
export function identifierKey(system: string, value: string): string {
  return `${system}|${value.replace(/[\s.\-/]/g, '').toUpperCase()}`;
}

@Injectable()
export class PatientsService {
  constructor(
    @Inject(PATIENT_RECORDS) private readonly records: PatientRecordRepository,
    @Inject(PHI_CIPHER) private readonly cipher: PhiCipher,
    @Inject(AUDIT_TRAIL) private readonly audit: AuditTrail,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async create(input: unknown, actor: Principal): Promise<PatientResource> {
    const patient = validate(patientInputSchema, input);
    const id = this.ids.next();
    const now = this.clock.now();

    await this.records.insert({
      id,
      versionId: 1,
      lastUpdated: now,
      ciphertext: this.cipher.encrypt(JSON.stringify(patient), `Patient/${id}`),
      identifierIndexes: patient.identifier.map((i) =>
        this.cipher.blindIndex(identifierKey(i.system, i.value)),
      ),
    });
    await this.audit.record({
      action: 'patient.created',
      actor,
      entity: { type: 'Patient', id },
      outcome: 'success',
      occurredAt: now,
    });
    return toResource(id, 1, now, patient);
  }

  async read(id: string, actor: Principal): Promise<PatientResource> {
    const record = await this.records.findById(id);
    await this.audit.record({
      action: 'patient.read',
      actor,
      entity: { type: 'Patient', id },
      outcome: record ? 'success' : 'not-found',
      occurredAt: this.clock.now(),
    });
    if (!record) throw new ResourceNotFoundError('Patient', id);
    return this.decrypt(record);
  }

  /** Exact match on `system|value` through the blind index; no plaintext is ever queried. */
  async searchByIdentifier(
    system: string,
    value: string,
    actor: Principal,
  ): Promise<PatientResource[]> {
    const record = await this.records.findByIdentifierIndex(
      this.cipher.blindIndex(identifierKey(system, value)),
    );
    await this.audit.record({
      action: 'patient.searched',
      actor,
      entity: { type: 'Patient', id: record?.id ?? '(none)' },
      outcome: record ? 'success' : 'not-found',
      occurredAt: this.clock.now(),
    });
    return record ? [this.decrypt(record)] : [];
  }

  async exists(id: string): Promise<boolean> {
    return (await this.records.findById(id)) !== null;
  }

  private decrypt(record: PatientRecord): PatientResource {
    const body = JSON.parse(
      this.cipher.decrypt(record.ciphertext, `Patient/${record.id}`),
    ) as PatientInput;
    return toResource(record.id, record.versionId, record.lastUpdated, body);
  }
}

function toResource(
  id: string,
  version: number,
  lastUpdated: Date,
  body: PatientInput,
): PatientResource {
  return {
    ...body,
    id,
    meta: { versionId: String(version), lastUpdated: lastUpdated.toISOString() },
  };
}
