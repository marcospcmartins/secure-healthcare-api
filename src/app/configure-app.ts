import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { HttpException } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { OperationOutcomeFilter } from '../infrastructure/http/operation-outcome.filter.js';

export interface HttpSecurityOptions {
  rateLimitMax: number;
  rateLimitWindow: string;
}

/**
 * HTTP hardening shared by main.ts and the e2e tests, so tests exercise the real setup.
 */
export async function configureApp(
  app: NestFastifyApplication,
  options: HttpSecurityOptions,
): Promise<void> {
  // Security headers (HSTS, no sniffing, frame denial...). This is a JSON API: no CSP exceptions needed.
  await app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'none'"] } } });

  // Per-IP throttling. Behind the ALB, TRUST_PROXY=true makes request.ip the real client IP.
  await app.register(rateLimit, {
    max: options.rateLimitMax,
    timeWindow: options.rateLimitWindow,
    // Thrown as an HttpException so the global filter renders it as an OperationOutcome.
    errorResponseBuilder: (_request, context) =>
      new HttpException(`rate limit exceeded, retry in ${context.after}`, 429),
  });

  // FHIR clients send application/fhir+json. With `rawBody: true` on the app, the raw
  // bytes are kept on the request for HMAC verification.
  // Fastify's own JSON parser rejects __proto__ / constructor poisoning.
  const jsonParser = app.getHttpAdapter().getInstance().getDefaultJsonParser('error', 'error');
  app.useBodyParser('application/fhir+json', { bodyLimit: 1_048_576 }, (request, body, done) =>
    jsonParser(request as Parameters<typeof jsonParser>[0], body.toString('utf8'), done),
  );

  app.useGlobalFilters(new OperationOutcomeFilter());
  app.enableShutdownHooks();
}
