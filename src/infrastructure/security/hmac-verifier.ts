import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export interface HmacClient {
  id: string;
  /** Shared secret, at least 32 bytes. */
  secret: Buffer;
  scopes: string[];
}

export interface SignedRequest {
  method: string;
  /** Path including the query string, exactly as sent. */
  path: string;
  body: Buffer;
  headers: {
    clientId?: string;
    timestamp?: string;
    nonce?: string;
    signature?: string;
  };
}

/** Remembers nonces for the replay window. Use Redis (or DynamoDB TTL) with several instances. */
export interface NonceStore {
  /** Returns false if the nonce was already used. */
  remember(key: string, ttlMs: number): Promise<boolean>;
}

export class InMemoryNonceStore implements NonceStore {
  private readonly seen = new Map<string, number>();

  async remember(key: string, ttlMs: number): Promise<boolean> {
    const now = Date.now();
    for (const [k, expiresAt] of this.seen) if (expiresAt <= now) this.seen.delete(k);
    if (this.seen.has(key)) return false;
    this.seen.set(key, now + ttlMs);
    return true;
  }
}

export class HmacAuthError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'HmacAuthError';
  }
}

/** The exact string both sides sign. Any change to method, path, time, nonce or body breaks it. */
export function canonicalString(
  request: Pick<SignedRequest, 'method' | 'path' | 'body'>,
  timestamp: string,
  nonce: string,
): string {
  const bodyHash = createHash('sha256').update(request.body).digest('hex');
  return [request.method.toUpperCase(), request.path, timestamp, nonce, bodyHash].join('\n');
}

export function sign(secret: Buffer, canonical: string): string {
  return createHmac('sha256', secret).update(canonical, 'utf8').digest('hex');
}

/**
 * Server-to-server authentication by request signing (HMAC-SHA256).
 * Protects integrity of the whole request and blocks replays with a time window + nonce.
 * The secret never travels on the wire, unlike a static API key.
 */
export class HmacVerifier {
  constructor(
    private readonly clients: Map<string, HmacClient>,
    private readonly nonces: NonceStore,
    private readonly windowMs = 5 * 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  async verify(request: SignedRequest): Promise<HmacClient> {
    const { clientId, timestamp, nonce, signature } = request.headers;
    if (!clientId || !timestamp || !nonce || !signature) {
      throw new HmacAuthError('missing signature headers');
    }

    const client = this.clients.get(clientId);
    // Same error for unknown client and bad signature: do not reveal which ids exist.
    if (!client) throw new HmacAuthError('invalid signature');

    const sentAt = Number(timestamp) * 1000;
    if (!Number.isFinite(sentAt) || Math.abs(this.now() - sentAt) > this.windowMs) {
      throw new HmacAuthError('timestamp outside the allowed window');
    }

    const expected = Buffer.from(
      sign(client.secret, canonicalString(request, timestamp, nonce)),
      'hex',
    );
    const received = Buffer.from(signature, 'hex');
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
      throw new HmacAuthError('invalid signature');
    }

    if (!(await this.nonces.remember(`${clientId}:${nonce}`, 2 * this.windowMs))) {
      throw new HmacAuthError('replayed request');
    }
    return client;
  }
}
