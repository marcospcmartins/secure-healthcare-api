# ADR 0001: Hexagonal architecture with explicit injection tokens

- Status: accepted
- Date: 2026-12

## Context

Security rules (who may read what, what is encrypted, what is audited) must be testable
without a database, an identity provider or AWS. Framework details should not leak into
those rules.

## Decision

- `domain/`: FHIR resource schemas and domain errors. No framework imports.
- `application/`: use cases (`PatientsService`, `EncountersService`) that depend only on
  ports (`PatientRecordRepository`, `PhiCipher`, `AuditTrail`, `Clock`...).
- `infrastructure/`: adapters (PostgreSQL, AES-GCM cipher, JWT/HMAC verifiers, HTTP).
- Every dependency is injected with an explicit token (`@Inject(TOKEN)`), so the code does
  not depend on TypeScript reflection metadata and runs the same under tsc, tsx and Vitest.
- `AppModule.withAdapters()` is the single wiring point; tests reuse it with in-memory
  adapters, so the e2e tests exercise the real guards, filters and HTTP hardening.

## Consequences

- Use cases are unit-tested in milliseconds; the PostgreSQL adapter has its own
  integration test against a real database in CI.
- Swapping the storage (e.g. Aurora, DynamoDB) or the key provider (KMS) touches one adapter.
