import { randomUUID } from 'node:crypto';
import {
  Inject,
  Module,
  type DynamicModule,
  type OnApplicationShutdown,
  type Provider,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type pg from 'pg';
import { EncountersService } from '../application/encounters.service.js';
import { PatientsService } from '../application/patients.service.js';
import {
  AUDIT_TRAIL,
  CLOCK,
  ENCOUNTER_RECORDS,
  ID_GENERATOR,
  PATIENT_RECORDS,
  PHI_CIPHER,
} from '../application/ports.js';
import type { Env } from '../config/env.js';
import { HttpAuditTrail, LoggerAuditTrail } from '../infrastructure/audit/audit-trails.js';
import { AuthGuard, HMAC_VERIFIER, JWT_VERIFIER } from '../infrastructure/http/auth.guard.js';
import { EncountersController } from '../infrastructure/http/encounters.controller.js';
import { PatientsController } from '../infrastructure/http/patients.controller.js';
import { PublicController } from '../infrastructure/http/public.controller.js';
import { PostgresEncounterRepository } from '../infrastructure/persistence/postgres-encounter.repository.js';
import { PostgresPatientRepository } from '../infrastructure/persistence/postgres-patient.repository.js';
import { PG_POOL, createPool } from '../infrastructure/persistence/postgres.js';
import { HmacVerifier, InMemoryNonceStore } from '../infrastructure/security/hmac-verifier.js';
import { JwtVerifier } from '../infrastructure/security/jwt-verifier.js';
import { AesGcmPhiCipher, parseKeyList } from '../infrastructure/security/phi-cipher.js';

@Module({})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return AppModule.withAdapters([
      { provide: PG_POOL, useFactory: () => createPool(env.DATABASE_URL, env.DATABASE_SSL) },
      { provide: PATIENT_RECORDS, useClass: PostgresPatientRepository },
      { provide: ENCOUNTER_RECORDS, useClass: PostgresEncounterRepository },
      { provide: PoolCloser, useClass: PoolCloser },
      {
        provide: PHI_CIPHER,
        useFactory: () =>
          new AesGcmPhiCipher({
            keys: parseKeyList(env.PHI_ENCRYPTION_KEYS),
            activeVersion: env.PHI_ACTIVE_KEY_VERSION,
            indexKey: Buffer.from(env.BLIND_INDEX_KEY, 'base64'),
          }),
      },
      {
        provide: JWT_VERIFIER,
        useFactory: () =>
          JwtVerifier.create({
            issuer: env.JWT_ISSUER,
            audience: env.JWT_AUDIENCE,
            jwksUrl: env.JWT_JWKS_URL,
            publicKeyPem: env.JWT_PUBLIC_KEY?.replace(/\\n/g, '\n'),
            publicKeyAlg: env.JWT_PUBLIC_KEY_ALG,
          }),
      },
      {
        provide: HMAC_VERIFIER,
        useFactory: () =>
          new HmacVerifier(
            new Map(
              env.HMAC_CLIENTS.map((c) => [
                c.id,
                { id: c.id, secret: Buffer.from(c.secret, 'base64'), scopes: c.scopes },
              ]),
            ),
            new InMemoryNonceStore(),
          ),
      },
      {
        provide: AUDIT_TRAIL,
        useFactory: () =>
          env.AUDIT_PIPELINE_URL
            ? new HttpAuditTrail(env.AUDIT_PIPELINE_URL, env.AUDIT_TENANT_ID)
            : new LoggerAuditTrail(),
      },
    ]);
  }

  /** Same wiring with replaceable adapters: tests plug in in-memory repositories and test keys. */
  static withAdapters(adapters: Provider[]): DynamicModule {
    return {
      module: AppModule,
      controllers: [PublicController, PatientsController, EncountersController],
      providers: [
        { provide: ID_GENERATOR, useValue: { next: () => randomUUID() } },
        { provide: CLOCK, useValue: { now: () => new Date() } },
        ...adapters,
        { provide: APP_GUARD, useClass: AuthGuard },
        PatientsService,
        EncountersService,
      ],
    };
  }
}

class PoolCloser implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
