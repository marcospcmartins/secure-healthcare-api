import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AesGcmPhiCipher, parseKeyList } from '../../src/infrastructure/security/phi-cipher.js';

const v1 = randomBytes(32);
const v2 = randomBytes(32);
const indexKey = randomBytes(32);

describe('AesGcmPhiCipher', () => {
  const cipher = new AesGcmPhiCipher({ keys: { v1 }, activeVersion: 'v1', indexKey });

  it('round-trips and never repeats a ciphertext', () => {
    const a = cipher.encrypt('Maria Clara', 'Patient/1');
    const b = cipher.encrypt('Maria Clara', 'Patient/1');
    expect(a).not.toEqual(b); // random IV
    expect(a).not.toContain('Maria');
    expect(cipher.decrypt(a, 'Patient/1')).toBe('Maria Clara');
  });

  it('rejects a ciphertext moved to another record (AAD binding)', () => {
    const ciphertext = cipher.encrypt('secret', 'Patient/1');
    expect(() => cipher.decrypt(ciphertext, 'Patient/2')).toThrow();
  });

  it('rejects tampered ciphertext (authentication tag)', () => {
    const [version, iv, tag, body] = cipher.encrypt('secret', 'Patient/1').split('.');
    const flipped = Buffer.from(body!, 'base64url');
    flipped[0] = flipped[0]! ^ 0xff;
    expect(() =>
      cipher.decrypt([version, iv, tag, flipped.toString('base64url')].join('.'), 'Patient/1'),
    ).toThrow();
  });

  it('supports key rotation: new data uses the active key, old data still decrypts', () => {
    const old = cipher.encrypt('legacy', 'Patient/1');
    const rotated = new AesGcmPhiCipher({ keys: { v1, v2 }, activeVersion: 'v2', indexKey });
    expect(rotated.encrypt('new', 'Patient/1').startsWith('v2.')).toBe(true);
    expect(rotated.decrypt(old, 'Patient/1')).toBe('legacy');
  });

  it('produces deterministic blind indexes that depend on the key', () => {
    expect(cipher.blindIndex('cpf|12345678909')).toBe(cipher.blindIndex('cpf|12345678909'));
    const other = new AesGcmPhiCipher({
      keys: { v1 },
      activeVersion: 'v1',
      indexKey: randomBytes(32),
    });
    expect(other.blindIndex('cpf|12345678909')).not.toBe(cipher.blindIndex('cpf|12345678909'));
  });

  it('refuses weak configuration', () => {
    expect(
      () => new AesGcmPhiCipher({ keys: { v1: randomBytes(16) }, activeVersion: 'v1', indexKey }),
    ).toThrow();
    expect(() => new AesGcmPhiCipher({ keys: { v1 }, activeVersion: 'v9', indexKey })).toThrow();
  });

  it('parses a key list', () => {
    const keys = parseKeyList(`v1:${v1.toString('base64')}, v2:${v2.toString('base64')}`);
    expect(Object.keys(keys)).toEqual(['v1', 'v2']);
    expect(keys.v2).toEqual(v2);
  });
});
