import { randomBytes } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../src/app/app.module.js';
import { configureApp } from '../../src/app/configure-app.js';
import {
  AUDIT_TRAIL,
  ENCOUNTER_RECORDS,
  PATIENT_RECORDS,
  PHI_CIPHER,
} from '../../src/application/ports.js';
import { HMAC_VERIFIER, JWT_VERIFIER } from '../../src/infrastructure/http/auth.guard.js';
import {
  HmacVerifier,
  InMemoryNonceStore,
} from '../../src/infrastructure/security/hmac-verifier.js';
import { JwtVerifier } from '../../src/infrastructure/security/jwt-verifier.js';
import { AUDIENCE, ISSUER, testCipher, testSigner } from './fixtures.js';
import {
  InMemoryEncounterRepository,
  InMemoryPatientRepository,
  RecordingAuditTrail,
} from './in-memory.js';

/** Boots the real HTTP stack (guards, filters, helmet, rate limit) with in-memory adapters. */
export async function createTestApp(options: { rateLimitMax?: number } = {}) {
  const signer = await testSigner();
  const patients = new InMemoryPatientRepository();
  const encounters = new InMemoryEncounterRepository();
  const audit = new RecordingAuditTrail();
  const hmacClient = { id: 'lab-system', secret: randomBytes(32), scopes: ['system/Patient.read'] };

  const moduleRef = await Test.createTestingModule({
    imports: [
      AppModule.withAdapters([
        { provide: PATIENT_RECORDS, useValue: patients },
        { provide: ENCOUNTER_RECORDS, useValue: encounters },
        { provide: AUDIT_TRAIL, useValue: audit },
        { provide: PHI_CIPHER, useValue: testCipher() },
        {
          provide: JWT_VERIFIER,
          useValue: JwtVerifier.fromKey(signer.publicKey, { issuer: ISSUER, audience: AUDIENCE }),
        },
        {
          provide: HMAC_VERIFIER,
          useValue: new HmacVerifier(
            new Map([[hmacClient.id, hmacClient]]),
            new InMemoryNonceStore(),
          ),
        },
      ]),
    ],
  }).compile();

  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    rawBody: true,
  });
  await configureApp(app, {
    rateLimitMax: options.rateLimitMax ?? 1000,
    rateLimitWindow: '1 minute',
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  return { app, signer, patients, encounters, audit, hmacClient };
}
