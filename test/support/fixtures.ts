import { randomBytes } from 'node:crypto';
import { SignJWT, generateKeyPair, type CryptoKey } from 'jose';
import { CPF_SYSTEM, type EncounterInput, type PatientInput } from '../../src/domain/fhir.js';
import { AesGcmPhiCipher } from '../../src/infrastructure/security/phi-cipher.js';

export const ISSUER = 'https://auth.test/';
export const AUDIENCE = 'secure-healthcare-api';

export function testCipher(): AesGcmPhiCipher {
  return new AesGcmPhiCipher({
    keys: { v1: randomBytes(32) },
    activeVersion: 'v1',
    indexKey: randomBytes(32),
  });
}

export async function testSigner() {
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  async function token(
    scope: string,
    overrides: {
      sub?: string;
      issuer?: string;
      audience?: string;
      expiresIn?: string;
      key?: CryptoKey;
    } = {},
  ): Promise<string> {
    return new SignJWT({ scope })
      .setProtectedHeader({ alg: 'ES256' })
      .setSubject(overrides.sub ?? 'dr-house')
      .setIssuer(overrides.issuer ?? ISSUER)
      .setAudience(overrides.audience ?? AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(overrides.expiresIn ?? '5m')
      .sign(overrides.key ?? privateKey);
  }
  return { publicKey, token };
}

export function aPatient(overrides: Partial<PatientInput> = {}): PatientInput {
  return {
    resourceType: 'Patient',
    identifier: [{ system: CPF_SYSTEM, value: '123.456.789-09' }],
    name: [{ use: 'official', family: 'Silva', given: ['Maria', 'Clara'] }],
    gender: 'female',
    birthDate: '1987-03-14',
    telecom: [{ system: 'phone', value: '+55 32 99999-0000', use: 'mobile' }],
    ...overrides,
  };
}

export function anEncounter(
  patientId: string,
  overrides: Partial<EncounterInput> = {},
): EncounterInput {
  return {
    resourceType: 'Encounter',
    status: 'finished',
    class: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'AMB' },
    subject: { reference: `Patient/${patientId}` },
    period: { start: '2026-11-20T09:00:00-03:00', end: '2026-11-20T09:40:00-03:00' },
    serviceType: { text: 'Cardiology follow-up' },
    ...overrides,
  };
}
