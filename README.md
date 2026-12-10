# Secure healthcare API

[![CI](https://github.com/marcospcmartins/secure-healthcare-api/actions/workflows/ci.yml/badge.svg)](https://github.com/marcospcmartins/secure-healthcare-api/actions/workflows/ci.yml)
[![CodeQL](https://github.com/marcospcmartins/secure-healthcare-api/actions/workflows/codeql.yml/badge.svg)](https://github.com/marcospcmartins/secure-healthcare-api/actions/workflows/codeql.yml)

A **FHIR R4** API for `Patient` and `Encounter` built **secure by default**: the kind of
service a hospital exposes to clinical apps and partner systems, where a leak is not a bug
report but a regulatory incident (LGPD, HIPAA).

The domain is intentionally small. The point is everything around it:

| Concern                     | Implementation                                                                                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who is calling?             | Bearer **JWT** (RS256/ES256 via JWKS) for users; **HMAC-signed requests** with nonce + time window for systems ([ADR 0003](docs/adr/0003-authentication-jwt-and-hmac.md))                               |
| What may they do?           | **SMART-on-FHIR style scopes** (`user/Patient.read`, `system/Encounter.*`), deny-by-default global guard                                                                                                |
| What if the database leaks? | **AES-256-GCM field-level encryption** bound to the record id, versioned keys for rotation, **blind indexes** to search by CPF without storing it ([ADR 0002](docs/adr/0002-field-level-encryption.md)) |
| Who saw this record?        | **PHI access audit trail** on every read/search/write, **fail closed** if it cannot be recorded ([ADR 0004](docs/adr/0004-phi-access-audit-fail-closed.md))                                             |
| Abuse and malformed input   | Rate limiting, strict FHIR validation (unknown fields rejected), prototype-poisoning-safe JSON, 1 MB body limit, security headers                                                                       |
| Information leakage         | Errors as FHIR `OperationOutcome` without stack traces; logs redact credentials and bodies                                                                                                              |
| Infrastructure              | **Terraform** for AWS: WAF, private ECS Fargate, encrypted RDS PostgreSQL, KMS, Secrets Manager, VPC endpoints, alarms ([ADR 0005](docs/adr/0005-defense-in-depth-on-aws.md))                           |
| Supply chain                | CodeQL, dependency audit, Dependabot, IaC scan (Trivy), immutable image tags                                                                                                                            |

## Architecture

```mermaid
flowchart LR
    U[Clinical app<br/>JWT] --> WAF
    S[Lab system<br/>HMAC] --> WAF
    subgraph AWS [AWS sa-east-1]
        WAF[WAF<br/>managed rules + rate limit] --> ALB[ALB<br/>TLS 1.2/1.3]
        subgraph Private [Private subnets]
            ALB --> API[ECS Fargate<br/>read-only, non-root]
        end
        subgraph Isolated [Database subnets, no internet]
            RDS[(RDS PostgreSQL<br/>KMS + TLS)]
        end
        API --> RDS
        SM[Secrets Manager] -. keys .-> API
    end
    API -- PHI access events --> AUD[event-driven-audit-pipeline]
```

Inside the service, a **hexagonal** layout keeps security rules testable without
infrastructure ([ADR 0001](docs/adr/0001-hexagonal-architecture.md)):

```
src/
├── domain/                 FHIR schemas (strict), domain errors
├── application/            use cases + ports (repositories, PhiCipher, AuditTrail)
├── infrastructure/
│   ├── http/               controllers, global AuthGuard, OperationOutcome filter
│   ├── security/           JWT verifier, HMAC verifier, AES-GCM cipher, scopes
│   ├── persistence/        PostgreSQL repositories (ciphertext only)
│   └── audit/              log and HTTP audit trails
├── app/                    module wiring, HTTP hardening (helmet, rate limit, parsers)
└── main.ts
infra/terraform/            AWS stack
migrations/                 SQL migrations
```

### What the database actually stores

```
 id                                   | ciphertext
--------------------------------------+-------------------------------------------------
 f0fe5df1-57a1-4be9-81cc-79d9a516db17 | v1.GGwbe4CLgnSuuVNs.5FLtiDFJ6t1OHj4KvCaU8g.E1GQ…
```

Name, CPF, birth date and phone are inside the ciphertext. The CPF lookup table holds only
`HMAC(index_key, "system|normalized value")`.

## API

| Method | Path                                             | Scope                                         |
| ------ | ------------------------------------------------ | --------------------------------------------- |
| `POST` | `/fhir/Patient`                                  | `Patient.write`                               |
| `GET`  | `/fhir/Patient/{id}`                             | `Patient.read`                                |
| `GET`  | `/fhir/Patient?identifier={system}\|{value}`     | `Patient.read` (exact match only, no listing) |
| `POST` | `/fhir/Encounter`                                | `Encounter.write`                             |
| `GET`  | `/fhir/Encounter?subject=Patient/{id}&_count=20` | `Encounter.read`                              |
| `GET`  | `/fhir/metadata`                                 | public (CapabilityStatement)                  |
| `GET`  | `/health`                                        | public                                        |

### Calling it as a system (HMAC)

```text
x-client-id: lab-system
x-timestamp: 1796860000            # unix seconds, ±5 min
x-nonce:     3f1c...               # unique per request
x-signature: hex(HMAC_SHA256(secret,
               METHOD \n PATH?QUERY \n TIMESTAMP \n NONCE \n hex(SHA256(body))))
```

## Running locally

Requirements: Node.js 22, pnpm, Docker.

```bash
pnpm install
docker compose up -d postgres
pnpm keys:dev            # prints development keys; copy them into .env
cp .env.example .env     # then paste the generated values
DATABASE_URL=postgres://postgres:postgres@localhost:5432/healthcare pnpm migrate
pnpm dev
```

`pnpm keys:dev` also prints an ES256 private key so you can sign development tokens.

## Tests

```bash
pnpm test                                    # unit + e2e (real HTTP stack, in-memory storage)
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres \
pnpm vitest run test/integration             # PostgreSQL repositories
```

The e2e suite boots the real Fastify app (guards, filters, helmet, rate limit) and checks,
among others:

- 401 for missing, expired, wrong-issuer, wrong-audience and `alg: none` tokens; 403 for missing scopes
- HMAC: valid signature accepted, **replay rejected**, client scopes enforced
- no plaintext PHI in storage; search by CPF works regardless of formatting
- 422 with every validation issue; unknown fields and `__proto__` payloads rejected
- **503 and no data returned when the audit trail is down**
- security headers and 429 after the rate limit

## Deploying (AWS)

```bash
cd infra/terraform
cp terraform.tfvars.example terraform.tfvars   # certificate, image digest, identity provider
terraform init && terraform plan
```

Before the first deploy, store the application keys in the secret printed as
`app_keys_secret_arn` (JSON with `PHI_ENCRYPTION_KEYS`, `PHI_ACTIVE_KEY_VERSION`,
`BLIND_INDEX_KEY`, `HMAC_CLIENTS`). Run `migrations/` with a one-off ECS task.

## Next steps

- Envelope encryption with per-record data keys from KMS, and a re-encryption job for key rotation
- Dedicated least-privilege database role for the app (today it uses the RDS-managed master user)
- Shared nonce store (Redis/DynamoDB TTL) for multi-instance HMAC replay protection
- OpenTelemetry traces; `Patient` update with optimistic concurrency (`If-Match` on `meta.versionId`)

## License

MIT
