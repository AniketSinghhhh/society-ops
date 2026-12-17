import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

export type AuditKind = 'NODE' | 'TOOL' | 'LLM' | 'DECISION';

/** Make arbitrary values safe and small for the audit table: drop vectors, cap strings/arrays. */
export function sanitize(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string')
    return value.length > 600 ? `${value.slice(0, 600)}…` : value;
  if (typeof value !== 'object') return value;
  if (depth > 5) return '[…]';
  if (Array.isArray(value)) {
    if (value.length > 16 && value.every((v) => typeof v === 'number'))
      return `[vector(${value.length})]`;
    return value.slice(0, 30).map((v) => sanitize(v, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (/embedding/i.test(k) && Array.isArray(v))
      out[k] = `[vector(${v.length})]`;
    else if (k === 'lockToken') continue;
    else out[k] = sanitize(v, depth + 1);
  }
  return out;
}

@Injectable()
export class AuditService {
  private readonly log = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  startRun(
    trigger: string,
    ref: { ticketId?: string | null; messageId?: string | null },
  ) {
    return this.prisma.db.agentRun.create({
      data: {
        trigger,
        ticketId: ref.ticketId ?? null,
        messageId: ref.messageId ?? null,
      },
    });
  }

  async finishRun(
    runId: string,
    status: 'DONE' | 'FAILED',
    outcome: string,
    ticketId?: string | null,
  ) {
    await this.prisma.db.agentRun.update({
      where: { id: runId },
      data: {
        status,
        outcome: outcome.slice(0, 300),
        finishedAt: new Date(),
        ...(ticketId ? { ticketId } : {}),
      },
    });
    // Backfill the ticket id on entries logged before the ticket existed.
    if (ticketId)
      await this.prisma.db.auditLog.updateMany({
        where: { runId, ticketId: null },
        data: { ticketId },
      });
  }

  async record(entry: {
    runId: string;
    ticketId?: string | null;
    kind: AuditKind;
    name: string;
    input?: unknown;
    output?: unknown;
    error?: string;
    durationMs?: number;
  }) {
    try {
      await this.prisma.db.auditLog.create({
        data: {
          runId: entry.runId,
          ticketId: entry.ticketId ?? null,
          kind: entry.kind,
          name: entry.name,
          input: sanitize(entry.input) as object,
          output: sanitize(entry.output) as object,
          error: entry.error?.slice(0, 1000),
          durationMs: entry.durationMs,
        },
      });
    } catch (e) {
      // Auditing must never break the workflow.
      this.log.error(`audit write failed: ${(e as Error).message}`);
    }
  }

  runs(filter: { ticketId?: string; limit?: number }) {
    return this.prisma.db.agentRun.findMany({
      where: filter.ticketId ? { ticketId: filter.ticketId } : undefined,
      orderBy: { startedAt: 'desc' },
      take: filter.limit ?? 50,
      include: { logs: { orderBy: { createdAt: 'asc' } } },
    });
  }
}
