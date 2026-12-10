import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { AuditTrail, PhiAccessEntry } from '../../application/ports.js';

/** Structured log line per PHI access (shipped to CloudWatch Logs in AWS). */
export class LoggerAuditTrail implements AuditTrail {
  private readonly logger = new Logger('PhiAccess');

  async record(entry: PhiAccessEntry): Promise<void> {
    this.logger.log(
      JSON.stringify({
        action: entry.action,
        actor: `${entry.actor.type}:${entry.actor.id}`,
        entity: `${entry.entity.type}/${entry.entity.id}`,
        outcome: entry.outcome,
        occurredAt: entry.occurredAt.toISOString(),
      }),
    );
  }
}

/**
 * Sends PHI access events to event-driven-audit-pipeline
 * (github.com/marcospcmartins/event-driven-audit-pipeline), which stores them durably
 * and serves a per-patient access timeline.
 *
 * Fail closed: if the access cannot be audited, the request fails (503) instead of
 * returning health data without a trace. See docs/adr/0004.
 */
export class HttpAuditTrail implements AuditTrail {
  constructor(
    private readonly baseUrl: string,
    private readonly tenantId: string,
    private readonly timeoutMs = 2_000,
  ) {}

  async record(entry: PhiAccessEntry): Promise<void> {
    const response = await fetch(new URL('/v1/audit-events', this.baseUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
      body: JSON.stringify({
        eventId: randomUUID(),
        schemaVersion: 1,
        tenantId: this.tenantId,
        occurredAt: entry.occurredAt.toISOString(),
        actor: { type: entry.actor.type === 'user' ? 'user' : 'service', id: entry.actor.id },
        action: entry.action,
        entity: { type: entry.entity.type.toLowerCase(), id: sanitizeId(entry.entity.id) },
        metadata: { outcome: entry.outcome },
      }),
    });
    if (response.status !== 202) {
      throw new AuditUnavailableError(`audit pipeline answered ${response.status}`);
    }
  }
}

export class AuditUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuditUnavailableError';
  }
}

function sanitizeId(id: string): string {
  return id.replace(/[^A-Za-z0-9._:-]/g, '_').slice(0, 128);
}
