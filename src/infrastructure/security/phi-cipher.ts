import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import type { PhiCipher } from '../../application/ports.js';

export interface KeyRingConfig {
  /** Versioned 256-bit data keys, e.g. { v1: <32 bytes>, v2: <32 bytes> }. */
  keys: Record<string, Buffer>;
  /** Version used to encrypt new data. Older versions stay available to decrypt. */
  activeVersion: string;
  /** Separate 256-bit key for blind indexes, so a leak of one key does not expose the other. */
  indexKey: Buffer;
}

/**
 * Application-level encryption with AES-256-GCM (authenticated encryption).
 *
 * Format: `<keyVersion>.<iv>.<authTag>.<ciphertext>` (base64url parts).
 * - A random 96-bit IV per message.
 * - The record id is bound as AAD: a ciphertext copied to another row fails to decrypt.
 * - The key version prefix allows key rotation without re-encrypting everything at once.
 *
 * In production the keys come from AWS KMS (envelope encryption) via Secrets Manager;
 * see docs/adr/0002-field-level-encryption.md.
 */
export class AesGcmPhiCipher implements PhiCipher {
  constructor(private readonly config: KeyRingConfig) {
    for (const [version, key] of Object.entries(config.keys)) {
      if (key.length !== 32) throw new Error(`encryption key ${version} must be 32 bytes`);
      if (version.includes('.')) throw new Error(`key version ${version} must not contain "."`);
    }
    if (!config.keys[config.activeVersion]) throw new Error('active key version not found');
    if (config.indexKey.length !== 32) throw new Error('blind index key must be 32 bytes');
  }

  encrypt(plaintext: string, context: string): string {
    const version = this.config.activeVersion;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.config.keys[version]!, iv);
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [version, iv, cipher.getAuthTag(), ciphertext]
      .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
      .join('.');
  }

  decrypt(payload: string, context: string): string {
    const [version, iv, tag, ciphertext] = payload.split('.');
    const key = version ? this.config.keys[version] : undefined;
    if (!key || !iv || !tag || ciphertext === undefined) {
      throw new Error('unreadable ciphertext');
    }
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  blindIndex(value: string): string {
    return createHmac('sha256', this.config.indexKey).update(value, 'utf8').digest('base64url');
  }
}

/** Parses `v1:<base64>,v2:<base64>` into a key map. */
export function parseKeyList(list: string): Record<string, Buffer> {
  const keys: Record<string, Buffer> = {};
  for (const entry of list
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)) {
    const [version, material] = entry.split(':');
    if (!version || !material) throw new Error('PHI_ENCRYPTION_KEYS must look like v1:<base64>');
    keys[version] = Buffer.from(material, 'base64');
  }
  return keys;
}
