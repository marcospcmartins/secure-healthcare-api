import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  HmacVerifier,
  InMemoryNonceStore,
  canonicalString,
  sign,
  type SignedRequest,
} from '../../src/infrastructure/security/hmac-verifier.js';

const secret = randomBytes(32);
const now = 1_800_000_000_000;
const client = { id: 'lab-system', secret, scopes: ['system/Patient.read'] };

function verifier() {
  return new HmacVerifier(
    new Map([[client.id, client]]),
    new InMemoryNonceStore(),
    300_000,
    () => now,
  );
}

function signed(overrides: Partial<SignedRequest> = {}, at = now, nonce = 'n-1'): SignedRequest {
  const base = {
    method: 'GET',
    path: '/fhir/Patient?identifier=a|b',
    body: Buffer.alloc(0),
    ...overrides,
  };
  const timestamp = String(Math.floor(at / 1000));
  return {
    ...base,
    headers: {
      clientId: client.id,
      timestamp,
      nonce,
      signature: sign(secret, canonicalString(base, timestamp, nonce)),
      ...overrides.headers,
    },
  };
}

describe('HmacVerifier', () => {
  it('accepts a correctly signed request', async () => {
    await expect(verifier().verify(signed())).resolves.toMatchObject({ id: 'lab-system' });
  });

  it('rejects a modified body or path', async () => {
    const original = signed({ method: 'POST', body: Buffer.from('{"a":1}') });
    await expect(verifier().verify({ ...original, body: Buffer.from('{"a":2}') })).rejects.toThrow(
      'invalid signature',
    );
    await expect(verifier().verify({ ...original, path: '/fhir/Encounter' })).rejects.toThrow(
      'invalid signature',
    );
  });

  it('rejects requests outside the time window', async () => {
    await expect(verifier().verify(signed({}, now - 6 * 60_000))).rejects.toThrow('window');
  });

  it('rejects a replayed request', async () => {
    const v = verifier();
    const request = signed();
    await v.verify(request);
    await expect(v.verify(request)).rejects.toThrow('replayed');
  });

  it('does not reveal whether a client id exists', async () => {
    const request = signed();
    await expect(
      verifier().verify({ ...request, headers: { ...request.headers, clientId: 'nobody' } }),
    ).rejects.toThrow('invalid signature');
  });

  it('requires all headers', async () => {
    const request = signed();
    await expect(
      verifier().verify({ ...request, headers: { ...request.headers, nonce: undefined } }),
    ).rejects.toThrow('missing');
  });
});
