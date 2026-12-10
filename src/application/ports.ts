/**
 * Ports used by the use cases. PHI never reaches a repository in clear text:
 * the use cases encrypt it first (see PhiCipher), so every storage adapter,
 * including the in-memory one used in tests, only ever sees ciphertext.
 */

export const PATIENT_RECORDS = Symbol('PATIENT_RECORDS');
export const ENCOUNTER_RECORDS = Symbol('ENCOUNTER_RECORDS');
export const PHI_CIPHER = Symbol('PHI_CIPHER');
export const AUDIT_TRAIL = Symbol('AUDIT_TRAIL');
export const ID_GENERATOR = Symbol('ID_GENERATOR');
export const CLOCK = Symbol('CLOCK');

export interface PatientRecord {
  id: string;
  versionId: number;
  lastUpdated: Date;
  /** AES-256-GCM ciphertext of the FHIR resource body. */
  ciphertext: string;
  /** Blind indexes (keyed HMAC) of every identifier, for exact-match search. */
  identifierIndexes: string[];
}

export interface PatientRecordRepository {
  /** Throws DuplicateIdentifierError if any identifier index already exists. */
  insert(record: PatientRecord): Promise<void>;
  findById(id: string): Promise<PatientRecord | null>;
  findByIdentifierIndex(index: string): Promise<PatientRecord | null>;
}

export interface EncounterRecord {
  id: string;
  versionId: number;
  lastUpdated: Date;
  /** Opaque UUID, not PHI by itself; kept in clear text to list encounters by patient. */
  patientId: string;
  ciphertext: string;
}

export interface EncounterRecordRepository {
  insert(record: EncounterRecord): Promise<void>;
  listByPatient(patientId: string, limit: number): Promise<EncounterRecord[]>;
}

export interface PhiCipher {
  /** `context` is bound as additional authenticated data (e.g. the record id). */
  encrypt(plaintext: string, context: string): string;
  decrypt(ciphertext: string, context: string): string;
  /** Deterministic keyed hash for equality search without storing the value. */
  blindIndex(value: string): string;
}

export interface Principal {
  type: 'user' | 'client';
  id: string;
  scopes: string[];
}

export interface PhiAccessEntry {
  action:
    | 'patient.created'
    | 'patient.read'
    | 'patient.searched'
    | 'encounter.created'
    | 'encounter.listed';
  actor: Principal;
  entity: { type: 'Patient' | 'Encounter'; id: string };
  outcome: 'success' | 'not-found';
  occurredAt: Date;
}

/** Who accessed which health record, when. Required by LGPD/HIPAA-style controls. */
export interface AuditTrail {
  record(entry: PhiAccessEntry): Promise<void>;
}

export interface IdGenerator {
  next(): string;
}

export interface Clock {
  now(): Date;
}
