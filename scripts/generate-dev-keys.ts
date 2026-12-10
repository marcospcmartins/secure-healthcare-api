/**
 * Prints development-only secrets for .env: encryption keys, blind index key,
 * an HMAC client secret and an ES256 key pair to sign test JWTs.
 * Never use these values outside your machine.
 */
import { randomBytes } from 'node:crypto';
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';

const b64 = (n: number) => randomBytes(n).toString('base64');
const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true });

console.log(`PHI_ENCRYPTION_KEYS=v1:${b64(32)}`);
console.log('PHI_ACTIVE_KEY_VERSION=v1');
console.log(`BLIND_INDEX_KEY=${b64(32)}`);
console.log(
  `HMAC_CLIENTS=[{"id":"lab-system","secret":"${b64(32)}","scopes":["system/Patient.read","system/Encounter.*"]}]`,
);
console.log(`JWT_PUBLIC_KEY="${(await exportSPKI(publicKey)).replace(/\n/g, '\\n')}"`);
console.log('JWT_PUBLIC_KEY_ALG=ES256');
console.log(
  `\n# Private key to sign dev tokens (keep out of .env):\n${await exportPKCS8(privateKey)}`,
);
