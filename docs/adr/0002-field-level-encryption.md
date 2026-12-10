# ADR 0002: Application-level encryption with blind indexes

- Status: accepted
- Date: 2026-12

## Context

RDS encryption at rest protects disks and snapshots, but anyone with SQL access (a leaked
credential, an over-privileged analyst, a SQL injection) still reads health data in clear
text. Patients must still be searchable by document number (CPF).

## Decision

- The use case encrypts the whole FHIR resource body with **AES-256-GCM** before it reaches
  any repository. Each message has a random 96-bit IV and an authentication tag.
- The record reference (`Patient/<id>`) is bound as **additional authenticated data**, so a
  ciphertext copied to another row does not decrypt.
- Ciphertexts carry a **key version** (`v1.`, `v2.`...). New data uses the active key; older
  versions stay available to decrypt, allowing rotation without downtime.
- Identifiers are searchable through a **blind index**: HMAC-SHA256 with a separate key over
  the normalized `system|value`. The database can answer "who has this CPF?" without ever
  storing the CPF.
- Keys come from Secrets Manager (encrypted with a KMS customer-managed key) and are injected
  by ECS. Next step: envelope encryption with per-record data keys from KMS.

## Consequences

- No free-text or range search over PHI in SQL. Search is exact-match on identifiers only,
  which is also a privacy feature (no "list all patients").
- A database dump without the application keys is useless.
- Losing the keys means losing the data: keys need backup and access policies of their own.
