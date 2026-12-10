import { Inject, Injectable } from '@nestjs/common';
import { InvalidResourceError } from '../domain/errors.js';
import {
  encounterInputSchema,
  patientIdFromReference,
  type EncounterInput,
  type EncounterResource,
} from '../domain/fhir.js';
import { validate } from '../domain/validate.js';
import { PatientsService } from './patients.service.js';
import {
  AUDIT_TRAIL,
  CLOCK,
  ENCOUNTER_RECORDS,
  ID_GENERATOR,
  PHI_CIPHER,
  type AuditTrail,
  type Clock,
  type EncounterRecord,
  type EncounterRecordRepository,
  type IdGenerator,
  type PhiCipher,
  type Principal,
} from './ports.js';

@Injectable()
export class EncountersService {
  constructor(
    @Inject(ENCOUNTER_RECORDS) private readonly records: EncounterRecordRepository,
    @Inject(PatientsService) private readonly patients: PatientsService,
    @Inject(PHI_CIPHER) private readonly cipher: PhiCipher,
    @Inject(AUDIT_TRAIL) private readonly audit: AuditTrail,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async create(input: unknown, actor: Principal): Promise<EncounterResource> {
    const encounter = validate(encounterInputSchema, input);
    const patientId = patientIdFromReference(encounter.subject.reference);
    if (!(await this.patients.exists(patientId))) {
      throw new InvalidResourceError([
        `subject.reference: ${encounter.subject.reference} does not exist`,
      ]);
    }

    const id = this.ids.next();
    const now = this.clock.now();
    await this.records.insert({
      id,
      versionId: 1,
      lastUpdated: now,
      patientId,
      ciphertext: this.cipher.encrypt(JSON.stringify(encounter), `Encounter/${id}`),
    });
    await this.audit.record({
      action: 'encounter.created',
      actor,
      entity: { type: 'Encounter', id },
      outcome: 'success',
      occurredAt: now,
    });
    return toResource(id, 1, now, encounter);
  }

  async listByPatient(
    patientId: string,
    limit: number,
    actor: Principal,
  ): Promise<EncounterResource[]> {
    const records = await this.records.listByPatient(patientId, limit);
    await this.audit.record({
      action: 'encounter.listed',
      actor,
      entity: { type: 'Encounter', id: `subject=Patient/${patientId}` },
      outcome: 'success',
      occurredAt: this.clock.now(),
    });
    return records.map((r) => this.decrypt(r));
  }

  private decrypt(record: EncounterRecord): EncounterResource {
    const body = JSON.parse(
      this.cipher.decrypt(record.ciphertext, `Encounter/${record.id}`),
    ) as EncounterInput;
    return toResource(record.id, record.versionId, record.lastUpdated, body);
  }
}

function toResource(
  id: string,
  version: number,
  lastUpdated: Date,
  body: EncounterInput,
): EncounterResource {
  return {
    ...body,
    id,
    meta: { versionId: String(version), lastUpdated: lastUpdated.toISOString() },
  };
}
