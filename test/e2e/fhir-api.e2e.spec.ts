import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CPF_SYSTEM } from '../../src/domain/fhir.js';
import { canonicalString, sign } from '../../src/infrastructure/security/hmac-verifier.js';
import { createTestApp } from '../support/app.js';
import { aPatient, anEncounter } from '../support/fixtures.js';

type TestApp = Awaited<ReturnType<typeof createTestApp>>;
const FHIR = { 'content-type': 'application/fhir+json' };

describe('FHIR API (e2e)', () => {
  let t: TestApp;
  let writer: string;
  let reader: string;

  beforeAll(async () => {
    t = await createTestApp();
    writer = `Bearer ${await t.signer.token('user/Patient.* user/Encounter.*')}`;
    reader = `Bearer ${await t.signer.token('user/Patient.read')}`;
  });

  afterAll(async () => {
    await t.app.close();
  });

  const inject = (...args: Parameters<TestApp['app']['inject']>) => t.app.inject(...args);

  async function createPatient(overrides = {}) {
    const response = await inject({
      method: 'POST',
      url: '/fhir/Patient',
      headers: { ...FHIR, authorization: writer },
      payload: JSON.stringify(aPatient(overrides)),
    });
    expect(response.statusCode).toBe(201);
    return response;
  }

  describe('authentication and authorization', () => {
    it('serves health and metadata without credentials', async () => {
      expect((await inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
      const metadata = await inject({ method: 'GET', url: '/fhir/metadata' });
      expect(metadata.json().resourceType).toBe('CapabilityStatement');
    });

    it('returns 401 with an OperationOutcome when no credentials are sent', async () => {
      const response = await inject({ method: 'GET', url: `/fhir/Patient/${randomUUID()}` });
      expect(response.statusCode).toBe(401);
      expect(response.headers['www-authenticate']).toContain('Bearer');
      expect(response.json()).toMatchObject({
        resourceType: 'OperationOutcome',
        issue: [{ code: 'security' }],
      });
    });

    it.each([
      ['expired', { expiresIn: '-1m' }],
      ['wrong audience', { audience: 'another-api' }],
      ['wrong issuer', { issuer: 'https://evil.example/' }],
    ])('rejects a token with %s', async (_label, overrides) => {
      const token = await t.signer.token('user/Patient.read', overrides);
      const response = await inject({
        method: 'GET',
        url: `/fhir/Patient/${randomUUID()}`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(response.statusCode).toBe(401);
      expect(response.json().issue[0].diagnostics).toBe('invalid token');
    });

    it('rejects an unsigned ("alg: none") token', async () => {
      const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
      const body = Buffer.from(JSON.stringify({ sub: 'x', scope: 'user/Patient.*' })).toString(
        'base64url',
      );
      const response = await inject({
        method: 'GET',
        url: `/fhir/Patient/${randomUUID()}`,
        headers: { authorization: `Bearer ${header}.${body}.` },
      });
      expect(response.statusCode).toBe(401);
    });

    it('returns 403 when the scope does not allow the action', async () => {
      const response = await inject({
        method: 'POST',
        url: '/fhir/Patient',
        headers: { ...FHIR, authorization: reader },
        payload: JSON.stringify(aPatient()),
      });
      expect(response.statusCode).toBe(403);
    });
  });

  describe('Patient', () => {
    it('creates, reads and searches a patient; stores no plaintext PHI', async () => {
      const created = await createPatient();
      const patient = created.json();
      expect(created.headers['content-type']).toContain('application/fhir+json');
      expect(created.headers.location).toBe(`/fhir/Patient/${patient.id}/_history/1`);

      const read = await inject({
        method: 'GET',
        url: `/fhir/Patient/${patient.id}`,
        headers: { authorization: reader },
      });
      expect(read.statusCode).toBe(200);
      expect(read.json().name[0].family).toBe('Silva');

      const search = await inject({
        method: 'GET',
        url: `/fhir/Patient?identifier=${encodeURIComponent(`${CPF_SYSTEM}|12345678909`)}`,
        headers: { authorization: reader },
      });
      expect(search.json()).toMatchObject({ resourceType: 'Bundle', type: 'searchset', total: 1 });

      const atRest = JSON.stringify([...t.patients.rows.values()]);
      expect(atRest).not.toContain('Silva');
      expect(atRest).not.toContain('12345678909');
    });

    it('returns 409 for a duplicate identifier', async () => {
      const response = await inject({
        method: 'POST',
        url: '/fhir/Patient',
        headers: { ...FHIR, authorization: writer },
        payload: JSON.stringify(
          aPatient({ identifier: [{ system: CPF_SYSTEM, value: '987.654.321-00' }] }),
        ),
      });
      expect(response.statusCode).toBe(201);
      const again = await inject({
        method: 'POST',
        url: '/fhir/Patient',
        headers: { ...FHIR, authorization: writer },
        payload: JSON.stringify(
          aPatient({ identifier: [{ system: CPF_SYSTEM, value: '98765432100' }] }),
        ),
      });
      expect(again.statusCode).toBe(409);
    });

    it('returns 422 with every validation issue', async () => {
      const response = await inject({
        method: 'POST',
        url: '/fhir/Patient',
        headers: { ...FHIR, authorization: writer },
        payload: JSON.stringify({ ...aPatient(), birthDate: '14/03/1987', extra: true }),
      });
      expect(response.statusCode).toBe(422);
      const diagnostics = response
        .json()
        .issue.map((i: { diagnostics: string }) => i.diagnostics)
        .join(' ');
      expect(diagnostics).toContain('birthDate');
      expect(diagnostics).toContain('extra');
    });

    it('rejects prototype-poisoning payloads', async () => {
      const response = await inject({
        method: 'POST',
        url: '/fhir/Patient',
        headers: { ...FHIR, authorization: writer },
        payload: '{"resourceType":"Patient","__proto__":{"admin":true}}',
      });
      expect(response.statusCode).toBe(400);
    });

    it('requires a targeted search', async () => {
      const response = await inject({
        method: 'GET',
        url: '/fhir/Patient',
        headers: { authorization: reader },
      });
      expect(response.statusCode).toBe(400);
    });
  });

  describe('Encounter', () => {
    it('creates encounters for an existing patient and lists them', async () => {
      const patient = (
        await createPatient({ identifier: [{ system: CPF_SYSTEM, value: '111.222.333-44' }] })
      ).json();
      const created = await inject({
        method: 'POST',
        url: '/fhir/Encounter',
        headers: { ...FHIR, authorization: writer },
        payload: JSON.stringify(anEncounter(patient.id)),
      });
      expect(created.statusCode).toBe(201);

      const list = await inject({
        method: 'GET',
        url: `/fhir/Encounter?subject=Patient/${patient.id}`,
        headers: { authorization: writer },
      });
      expect(list.json().entry[0].resource.serviceType.text).toBe('Cardiology follow-up');
    });

    it('rejects an encounter for an unknown patient', async () => {
      const response = await inject({
        method: 'POST',
        url: '/fhir/Encounter',
        headers: { ...FHIR, authorization: writer },
        payload: JSON.stringify(anEncounter(randomUUID())),
      });
      expect(response.statusCode).toBe(422);
    });
  });

  describe('system clients (HMAC)', () => {
    function signedHeaders(method: string, url: string, body = '', nonce = randomUUID()) {
      const timestamp = String(Math.floor(Date.now() / 1000));
      const canonical = canonicalString(
        { method, path: url, body: Buffer.from(body) },
        timestamp,
        nonce,
      );
      return {
        'x-client-id': t.hmacClient.id,
        'x-timestamp': timestamp,
        'x-nonce': nonce,
        'x-signature': sign(t.hmacClient.secret, canonical),
      };
    }

    it('accepts a signed request and blocks its replay', async () => {
      const url = `/fhir/Patient?identifier=${encodeURIComponent(`${CPF_SYSTEM}|12345678909`)}`;
      const headers = signedHeaders('GET', url);
      expect((await inject({ method: 'GET', url, headers })).statusCode).toBe(200);
      const replay = await inject({ method: 'GET', url, headers });
      expect(replay.statusCode).toBe(401);
      expect(replay.json().issue[0].diagnostics).toBe('replayed request');
    });

    it('enforces the client scopes', async () => {
      const body = JSON.stringify(aPatient());
      const response = await inject({
        method: 'POST',
        url: '/fhir/Patient',
        headers: { ...FHIR, ...signedHeaders('POST', '/fhir/Patient', body) },
        payload: body,
      });
      expect(response.statusCode).toBe(403);
    });
  });

  describe('audit and hardening', () => {
    it('records who accessed which record', () => {
      const actions = t.audit.entries.map((e) => `${e.actor.type}:${e.action}`);
      expect(actions).toContain('user:patient.created');
      expect(actions).toContain('user:patient.read');
      expect(actions).toContain('client:patient.searched');
      expect(actions).toContain('user:encounter.listed');
    });

    it('fails closed (503) when the access cannot be audited', async () => {
      const patient = (
        await createPatient({ identifier: [{ system: CPF_SYSTEM, value: '555.666.777-88' }] })
      ).json();
      t.audit.failing = true;
      try {
        const response = await inject({
          method: 'GET',
          url: `/fhir/Patient/${patient.id}`,
          headers: { authorization: reader },
        });
        expect(response.statusCode).toBe(503);
        expect(response.body).not.toContain('Silva');
      } finally {
        t.audit.failing = false;
      }
    });

    it('sends security headers', async () => {
      const response = await inject({ method: 'GET', url: '/health' });
      expect(response.headers['strict-transport-security']).toBeDefined();
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['content-security-policy']).toContain("default-src 'none'");
    });
  });
});

describe('rate limiting (e2e)', () => {
  it('returns 429 with an OperationOutcome after the limit', async () => {
    const t = await createTestApp({ rateLimitMax: 3 });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 4; i++)
        codes.push((await t.app.inject({ method: 'GET', url: '/health' })).statusCode);
      expect(codes).toEqual([200, 200, 200, 429]);
      const throttled = await t.app.inject({ method: 'GET', url: '/health' });
      expect(throttled.json()).toMatchObject({
        resourceType: 'OperationOutcome',
        issue: [{ code: 'throttled' }],
      });
    } finally {
      await t.app.close();
    }
  });
});
