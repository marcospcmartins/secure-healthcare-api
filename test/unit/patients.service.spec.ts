import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { PatientsService, identifierKey } from '../../src/application/patients.service.js';
import type { Principal } from '../../src/application/ports.js';
import { CPF_SYSTEM } from '../../src/domain/fhir.js';
import {
  DuplicateIdentifierError,
  InvalidResourceError,
  ResourceNotFoundError,
} from '../../src/domain/errors.js';
import { aPatient, testCipher } from '../support/fixtures.js';
import { InMemoryPatientRepository, RecordingAuditTrail } from '../support/in-memory.js';

const doctor: Principal = { type: 'user', id: 'dr-house', scopes: ['user/Patient.*'] };

describe('PatientsService', () => {
  let repo: InMemoryPatientRepository;
  let audit: RecordingAuditTrail;
  let service: PatientsService;

  beforeEach(() => {
    repo = new InMemoryPatientRepository();
    audit = new RecordingAuditTrail();
    service = new PatientsService(
      repo,
      testCipher(),
      audit,
      { next: () => randomUUID() },
      { now: () => new Date() },
    );
  });

  it('stores only ciphertext and blind indexes', async () => {
    const created = await service.create(aPatient(), doctor);
    const stored = JSON.stringify(repo.rows.get(created.id));
    for (const secret of [
      'Silva',
      'Maria',
      '123.456.789-09',
      '12345678909',
      '1987-03-14',
      '99999',
    ]) {
      expect(stored).not.toContain(secret);
    }
  });

  it('reads back the same resource with FHIR meta', async () => {
    const created = await service.create(aPatient(), doctor);
    const read = await service.read(created.id, doctor);
    expect(read).toEqual(created);
    expect(read.meta.versionId).toBe('1');
  });

  it('finds a patient by identifier regardless of formatting', async () => {
    const created = await service.create(aPatient(), doctor);
    const found = await service.searchByIdentifier(CPF_SYSTEM, '12345678909', doctor);
    expect(found.map((p) => p.id)).toEqual([created.id]);
  });

  it('rejects a second patient with the same identifier', async () => {
    await service.create(aPatient(), doctor);
    await expect(
      service.create(aPatient({ name: [{ family: 'Souza', given: ['Ana'] }] }), doctor),
    ).rejects.toBeInstanceOf(DuplicateIdentifierError);
  });

  it('rejects unknown fields instead of storing them unvalidated', async () => {
    await expect(service.create({ ...aPatient(), ssn: '000' }, doctor)).rejects.toBeInstanceOf(
      InvalidResourceError,
    );
  });

  it('audits every access, including misses', async () => {
    const created = await service.create(aPatient(), doctor);
    await service.read(created.id, doctor);
    await expect(service.read(randomUUID(), doctor)).rejects.toBeInstanceOf(ResourceNotFoundError);
    expect(audit.entries.map((e) => `${e.action}:${e.outcome}`)).toEqual([
      'patient.created:success',
      'patient.read:success',
      'patient.read:not-found',
    ]);
    expect(audit.entries.every((e) => e.actor.id === 'dr-house')).toBe(true);
  });

  it('normalizes identifiers before hashing', () => {
    expect(identifierKey('s', '123.456.789-09')).toBe(identifierKey('s', '12345678909'));
  });
});
