# ADR 0004: Audit every PHI access, and fail closed

- Status: accepted
- Date: 2026-12

## Context

Health data regulations (LGPD in Brazil, HIPAA in the US) expect the controller to know who
accessed which record and when. An access that happened but was not recorded is a compliance
gap that cannot be fixed afterwards.

## Decision

- Every create, read, search and list records an entry with actor, action, entity, outcome
  (`success` / `not-found`) and time, including misses (probing for ids is a signal too).
- The use case awaits the audit write **before** returning data. If the audit trail is
  unavailable, the request fails with `503` and no PHI is returned (fail closed).
- Adapters: structured log lines (CloudWatch) by default, or the
  [event-driven-audit-pipeline](https://github.com/marcospcmartins/event-driven-audit-pipeline),
  whose outbox makes "accepted" durable even if its broker is down.

## Consequences

- Availability of reads depends on the audit pipeline; that pipeline is designed to accept
  writes during broker outages, which keeps this coupling acceptable.
- Audit entries contain ids, never clinical content.
