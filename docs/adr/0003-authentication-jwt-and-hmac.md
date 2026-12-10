# ADR 0003: JWT scopes for users, HMAC request signing for systems

- Status: accepted
- Date: 2026-12

## Context

Two kinds of callers: clinical applications acting for a logged-in professional, and
back-office systems (labs, integration engines) calling machine to machine. Static API keys
were rejected: they travel on every request, are often logged, and prove nothing about the
request content.

## Decision

- **Users**: bearer JWT from the identity provider, verified against its JWKS. Only
  asymmetric algorithms (RS256, ES256) are accepted; `alg: none` and HS256 are rejected.
  Issuer, audience and expiry are mandatory. Authorization uses SMART-on-FHIR style scopes
  (`user/Patient.read`, `user/Encounter.*`).
- **Systems**: HMAC-SHA256 over `method, path+query, timestamp, nonce, sha256(body)`.
  The secret never travels; any change to the request breaks the signature. A ±5-minute
  window plus a nonce store block replays. Comparison is constant-time.
- **Deny by default**: a global guard protects every route; public routes opt out with
  `@Public()`, and a private route without `@RequireScope()` is rejected, so a forgotten
  decorator fails closed.
- Error messages never reveal why a token failed or whether a client id exists.

## Consequences

- With several instances, the nonce store must be shared (Redis or DynamoDB with TTL);
  the in-memory store is fine for a single instance and for tests.
- Clients must keep their clocks in sync (NTP), which is standard for servers.
