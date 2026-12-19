import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service.js';
import { toVectorLiteral } from '../prisma/prisma.factory.js';
import { OPEN_STATUSES } from '../common/domain.js';
import {
  decideDuplicate,
  type DedupeCandidate,
  type DedupeConfig,
  type DedupeDecision,
  type DedupeInput,
  relatedCategories,
} from './dedupe.js';

// RESOLVED tickets are still candidates: "still no water" after a fix should
// merge (and reopen) rather than create a second ticket.
const DEDUPE_STATUSES = [...OPEN_STATUSES, 'RESOLVED'];

export interface FastPathMatch {
  ticketId: string;
  messageId: string;
  similarity: number;
}

@Injectable()
export class DedupeService {
  readonly cfg: DedupeConfig;
  readonly fastPathThreshold: number;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.cfg = {
      threshold: config.get<number>('DEDUPE_SIM_THRESHOLD') ?? 0.88,
      windowHours: config.get<number>('DEDUPE_WINDOW_HOURS') ?? 24,
    };
    this.fastPathThreshold =
      config.get<number>('DEDUPE_FASTPATH_THRESHOLD') ?? 0.95;
  }

  /** Hard filters in SQL, similarity via pgvector, decision in pure code. */
  async findDuplicate(
    input: DedupeInput,
    issueEmbedding: number[],
  ): Promise<{ decision: DedupeDecision; candidates: DedupeCandidate[] }> {
    const vec = toVectorLiteral(issueEmbedding);
    const windowStart = new Date(
      input.now.getTime() - this.cfg.windowHours * 3_600_000,
    );
    const rows = await this.prisma.db.$queryRawUnsafe<
      {
        id: string;
        category: string;
        locationKey: string;
        assetId: string | null;
        status: string;
        lastReportedAt: Date;
        safetyRisk: boolean;
        similarity: number | null;
      }[]
    >(
      `SELECT t.id, t.category, t."locationKey", t."assetId", t.status, t."lastReportedAt", t."safetyRisk",
              GREATEST(
                COALESCE(MAX(1 - (m."issueEmbedding" <=> $1::vector)), 0),
                COALESCE(1 - (t.embedding <=> $1::vector), 0)
              )::float8 AS similarity
         FROM "Ticket" t
         LEFT JOIN "Message" m ON m."ticketId" = t.id AND m."issueEmbedding" IS NOT NULL
        WHERE t.status = ANY($2::text[])
          AND t.category = ANY($3::text[]) AND t."locationKey" = $4
          AND (t.status <> 'RESOLVED' OR t."lastReportedAt" >= $5)
          AND NOT t."isHistorical"
        GROUP BY t.id
        ORDER BY similarity DESC
        LIMIT 10`,
      vec,
      DEDUPE_STATUSES,
      relatedCategories(input.category),
      input.locationKey,
      windowStart,
    );
    const candidates: DedupeCandidate[] = rows.map((r) => ({
      ticketId: r.id,
      category: r.category,
      locationKey: r.locationKey,
      assetId: r.assetId,
      status: r.status,
      lastReportedAt: r.lastReportedAt,
      safetyRisk: r.safetyRisk,
      similarity: Number(r.similarity ?? 0),
    }));
    return {
      decision: decideDuplicate(input, candidates, this.cfg),
      candidates,
    };
  }

  /**
   * Pre-LLM fast path: is this raw message near-identical (>= 0.95) to a report
   * already attached to an open tower/common-area ticket in the same tower?
   * Lets a 30-message burst cost one LLM call instead of 30. Flat-scoped
   * tickets are excluded ("my tap is leaking" from two flats is two problems).
   */
  async fastPath(
    rawEmbedding: number[],
    towerId: string | null,
    now: Date,
  ): Promise<FastPathMatch | null> {
    const vec = toVectorLiteral(rawEmbedding);
    const windowStart = new Date(
      now.getTime() - this.cfg.windowHours * 3_600_000,
    );
    const rows = await this.prisma.db.$queryRawUnsafe<
      { ticketId: string; messageId: string; similarity: number }[]
    >(
      `SELECT m."ticketId", m.id AS "messageId", (1 - (m.embedding <=> $1::vector))::float8 AS similarity
         FROM "Message" m
         JOIN "Ticket" t ON t.id = m."ticketId"
        WHERE m.embedding IS NOT NULL
          AND t.status = ANY($2::text[])
          AND t.scope IN ('TOWER', 'COMMON')
          AND t."towerId" IS NOT DISTINCT FROM $3
          AND (t.status <> 'RESOLVED' OR t."lastReportedAt" >= $4)
          AND NOT t."safetyRisk"
        ORDER BY m.embedding <=> $1::vector
        LIMIT 3`,
      vec,
      DEDUPE_STATUSES,
      towerId,
      windowStart,
    );
    const best = rows[0];
    return best && Number(best.similarity) >= this.fastPathThreshold
      ? { ...best, similarity: Number(best.similarity) }
      : null;
  }
}
