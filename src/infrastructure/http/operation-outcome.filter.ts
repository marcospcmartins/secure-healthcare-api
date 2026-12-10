import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  DuplicateIdentifierError,
  InvalidResourceError,
  ResourceNotFoundError,
} from '../../domain/errors.js';
import { AuditUnavailableError } from '../audit/audit-trails.js';

type IssueCode =
  | 'invalid'
  | 'not-found'
  | 'duplicate'
  | 'security'
  | 'forbidden'
  | 'throttled'
  | 'exception'
  | 'transient';

/**
 * Every error becomes a FHIR OperationOutcome. Internal details and stack traces
 * never leave the process; unexpected errors are logged without request bodies.
 */
@Catch()
export class OperationOutcomeFilter implements ExceptionFilter {
  private readonly logger = new Logger(OperationOutcomeFilter.name);

  catch(error: unknown, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<FastifyReply>();
    const { status, code, diagnostics } = this.map(error);

    if (status === HttpStatus.UNAUTHORIZED) {
      reply.header('WWW-Authenticate', 'Bearer realm="fhir", error="invalid_token"');
    }
    reply
      .status(status)
      .header('content-type', 'application/fhir+json; charset=utf-8')
      .send({
        resourceType: 'OperationOutcome',
        issue: diagnostics.map((text) => ({ severity: 'error', code, diagnostics: text })),
      });
  }

  private map(error: unknown): { status: number; code: IssueCode; diagnostics: string[] } {
    if (error instanceof InvalidResourceError)
      return { status: 422, code: 'invalid', diagnostics: error.issues };
    if (error instanceof ResourceNotFoundError)
      return { status: 404, code: 'not-found', diagnostics: [error.message] };
    if (error instanceof DuplicateIdentifierError)
      return { status: 409, code: 'duplicate', diagnostics: [error.message] };
    if (error instanceof AuditUnavailableError) {
      this.logger.error(`audit trail unavailable: ${error.message}`);
      return { status: 503, code: 'transient', diagnostics: ['service temporarily unavailable'] };
    }
    if (error instanceof HttpException) {
      const status = error.getStatus();
      const code: IssueCode =
        status === 401
          ? 'security'
          : status === 403
            ? 'forbidden'
            : status === 429
              ? 'throttled'
              : status < 500
                ? 'invalid'
                : 'exception';
      return { status, code, diagnostics: [error.message] };
    }
    this.logger.error('unhandled error', error instanceof Error ? error.stack : String(error));
    return { status: 500, code: 'exception', diagnostics: ['internal error'] };
  }
}
