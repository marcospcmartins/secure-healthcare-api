import {
  createRemoteJWKSet,
  importSPKI,
  jwtVerify,
  type CryptoKey,
  type JWTVerifyGetKey,
  type KeyObject,
} from 'jose';

export interface JwtConfig {
  issuer: string;
  audience: string;
  /** Either a JWKS endpoint (identity provider) or a PEM public key. */
  jwksUrl?: string;
  publicKeyPem?: string;
  /** Algorithm of `publicKeyPem`. Default RS256. */
  publicKeyAlg?: 'RS256' | 'ES256';
}

export interface VerifiedToken {
  subject: string;
  scopes: string[];
}

const ALGORITHMS = ['RS256', 'ES256'];

/**
 * Verifies bearer tokens: signature (asymmetric only, never "none" or HS256),
 * issuer, audience and expiry, then extracts the subject and space-separated scopes.
 */
export class JwtVerifier {
  private constructor(
    private readonly key: JWTVerifyGetKey | CryptoKey | KeyObject,
    private readonly config: JwtConfig,
  ) {}

  static async create(config: JwtConfig): Promise<JwtVerifier> {
    if (config.jwksUrl) {
      return new JwtVerifier(createRemoteJWKSet(new URL(config.jwksUrl)), config);
    }
    if (config.publicKeyPem) {
      const key = await importSPKI(config.publicKeyPem, config.publicKeyAlg ?? 'RS256');
      return new JwtVerifier(key, config);
    }
    throw new Error('JWT_JWKS_URL or JWT_PUBLIC_KEY must be configured');
  }

  /** For tests and for keys already loaded by the caller. */
  static fromKey(key: CryptoKey | KeyObject, config: JwtConfig): JwtVerifier {
    return new JwtVerifier(key, config);
  }

  async verify(token: string): Promise<VerifiedToken> {
    const { payload } = await jwtVerify(token, this.key as JWTVerifyGetKey, {
      issuer: this.config.issuer,
      audience: this.config.audience,
      algorithms: ALGORITHMS,
      clockTolerance: 30,
    });
    if (!payload.sub) throw new Error('token has no subject');
    const scope = typeof payload.scope === 'string' ? payload.scope : '';
    return { subject: payload.sub, scopes: scope.split(' ').filter(Boolean) };
  }
}
