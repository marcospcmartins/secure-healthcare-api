import { SetMetadata, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Principal } from '../../application/ports.js';
import type { Permission } from '../security/scopes.js';

export const IS_PUBLIC = 'auth:isPublic';
export const REQUIRED_SCOPE = 'auth:requiredScope';

/** Opts a route out of authentication (health checks, capability statement). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Every non-public route must declare the scope it needs; the guard denies otherwise. */
export const RequireScope = (resource: string, permission: Permission) =>
  SetMetadata(REQUIRED_SCOPE, { resource, permission });

export const CurrentPrincipal = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Principal =>
    context.switchToHttp().getRequest<{ principal: Principal }>().principal,
);
