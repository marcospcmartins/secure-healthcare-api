import {
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import type { Principal } from '../../application/ports.js';
import { HmacAuthError, type HmacVerifier } from '../security/hmac-verifier.js';
import type { JwtVerifier } from '../security/jwt-verifier.js';
import { hasScope, type Permission } from '../security/scopes.js';
import { IS_PUBLIC, REQUIRED_SCOPE } from './auth.decorators.js';

export const JWT_VERIFIER = Symbol('JWT_VERIFIER');
export const HMAC_VERIFIER = Symbol('HMAC_VERIFIER');

type AuthenticatedRequest = FastifyRequest & { principal?: Principal; rawBody?: Buffer };

/**
 * Global guard, deny by default:
 * - routes are private unless marked @Public();
 * - private routes without @RequireScope() are rejected (forgetting it fails closed);
 * - users authenticate with a bearer JWT, systems with an HMAC-signed request.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(JWT_VERIFIER) private readonly jwt: JwtVerifier,
    @Inject(HMAC_VERIFIER) private readonly hmac: HmacVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const principal = await this.authenticate(request);
    request.principal = principal;

    const required = this.reflector.getAllAndOverride<{ resource: string; permission: Permission }>(
      REQUIRED_SCOPE,
      targets,
    );
    if (!required || !hasScope(principal.scopes, required.resource, required.permission)) {
      throw new ForbiddenException('insufficient scope');
    }
    return true;
  }

  private async authenticate(request: AuthenticatedRequest): Promise<Principal> {
    const authorization = request.headers.authorization;
    if (authorization?.startsWith('Bearer ')) {
      try {
        const token = await this.jwt.verify(authorization.slice('Bearer '.length));
        return { type: 'user', id: token.subject, scopes: token.scopes };
      } catch {
        // Never echo the verification error: it helps attackers tune forged tokens.
        throw new UnauthorizedException('invalid token');
      }
    }

    if (request.headers['x-signature']) {
      try {
        const client = await this.hmac.verify({
          method: request.method,
          path: request.url,
          body: request.rawBody ?? Buffer.alloc(0),
          headers: {
            clientId: header(request, 'x-client-id'),
            timestamp: header(request, 'x-timestamp'),
            nonce: header(request, 'x-nonce'),
            signature: header(request, 'x-signature'),
          },
        });
        return { type: 'client', id: client.id, scopes: client.scopes };
      } catch (error) {
        throw new UnauthorizedException(
          error instanceof HmacAuthError ? error.message : 'invalid signature',
        );
      }
    }

    throw new UnauthorizedException('authentication required');
  }
}

function header(request: FastifyRequest, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}
