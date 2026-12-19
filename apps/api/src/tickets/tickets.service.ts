import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { toVectorLiteral } from '../prisma/prisma.factory.js';
import {
  residentParticipant,
  type Participant,
  type Priority,
  OPEN_STATUSES,
} from '../common/domain.js';
import type { IntakeParse } from '../llm/schemas.js';
import type { ResolvedLocation } from './dedupe.js';

export interface CreateTicketInput {
  messageId: string;
  residentId: string;
  parse: IntakeParse;
  location: ResolvedLocation;
  priority: Priority;
  safetyRisk: boolean;
  slaDueAt: Date;
  issueEmbedding: number[];
}

const AREA_LABEL = (a: string) => a.toLowerCase().replace(/_/g, ' ');

/** Tower/common tickets get a location-level title (the first reporter's flat is irrelevant); flat tickets keep the parsed summary. */
/** First reporters with their names, so screens can show who raised a ticket. */
export const REPORTERS_PREVIEW = {
  orderBy: { createdAt: 'asc' as const },
  take: 3,
  select: { resident: { select: { id: true, name: true, flatId: true } } },
};

export function ticketSummary(
  parse: Pick<IntakeParse, 'issue' | 'summary'>,
  loc: Pick<ResolvedLocation, 'scope' | 'towerId' | 'commonArea' | 'floor'>,
): string {
  const issue = parse.issue.charAt(0).toUpperCase() + parse.issue.slice(1);
  if (loc.scope === 'TOWER' && loc.towerId)
    return `${issue} — Tower ${loc.towerId}`;
  if (loc.scope === 'FLOOR' && loc.towerId)
    return `${issue} — Tower ${loc.towerId}, floor ${loc.floor ?? '?'}`;
  if (loc.scope === 'COMMON')
    return `${issue} — ${AREA_LABEL(loc.commonArea ?? 'common area')}`;
  return parse.summary.replace(/[.\s]+$/, '').slice(0, 240);
}

@Injectable()
export class TicketsService {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.db;
  }

  async create(input: CreateTicketInput) {
    const { parse, location } = input;
    const ticket = await this.db.$transaction(async (tx) => {
      const t = await tx.ticket.create({
        data: {
          category: parse.category,
          issue: parse.issue.slice(0, 80),
          summary: ticketSummary(parse, location),
          towerId: location.towerId,
          floor: location.floor,
          flatId: location.flatId,
          commonArea: location.commonArea,
          scope: location.scope,
          locationKey: location.locationKey,
          assetId: location.assetId,
          urgency: parse.urgency,
          priority: input.priority,
          safetyRisk: input.safetyRisk,
          status: 'OPEN',
          slaDueAt: input.slaDueAt,
          reporterCount: 1,
        },
      });
      await tx.ticketReporter.create({
        data: {
          ticketId: t.id,
          residentId: input.residentId,
          messageId: input.messageId,
          isOriginal: true,
        },
      });
      await tx.message.update({
        where: { id: input.messageId },
        data: { ticketId: t.id, status: 'TICKETED', processedAt: new Date() },
      });
      await tx.ticketEvent.create({
        data: {
          ticketId: t.id,
          type: 'CREATED',
          actor: 'agent',
          data: {
            messageId: input.messageId,
            category: parse.category,
            priority: input.priority,
            safetyRisk: input.safetyRisk,
            locationKey: location.locationKey,
            containsInstructions: parse.containsInstructions,
            language: parse.language,
          },
        },
      });
      await tx.$executeRaw`UPDATE "Ticket" SET embedding = ${toVectorLiteral(input.issueEmbedding)}::vector WHERE id = ${t.id}`;
      return t;
    });
    return ticket;
  }

  /** Attach a duplicate report. Returns whether the resident is a new reporter and whether the ticket reopened. */
  async merge(
    ticketId: string,
    residentId: string,
    messageId: string,
    similarity: number,
    reason: string,
  ) {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.ticketReporter.findUnique({
        where: { ticketId_residentId: { ticketId, residentId } },
      });
      if (!existing)
        await tx.ticketReporter.create({
          data: { ticketId, residentId, messageId },
        });
      const before = await tx.ticket.findUniqueOrThrow({
        where: { id: ticketId },
      });
      const reopened = before.status === 'RESOLVED';
      const ticket = await tx.ticket.update({
        where: { id: ticketId },
        data: {
          reporterCount: existing ? undefined : { increment: 1 },
          lastReportedAt: new Date(),
          ...(reopened ? { status: 'IN_PROGRESS', resolvedAt: null } : {}),
        },
        include: { vendor: true },
      });
      await tx.message.update({
        where: { id: messageId },
        data: {
          ticketId,
          status: 'MERGED',
          similarity,
          processedAt: new Date(),
        },
      });
      await tx.ticketEvent.create({
        data: {
          ticketId,
          type: 'MERGED',
          actor: 'agent',
          data: {
            messageId,
            residentId,
            similarity,
            reason,
            newReporter: !existing,
          },
        },
      });
      if (reopened)
        await tx.ticketEvent.create({
          data: {
            ticketId,
            type: 'REOPENED',
            actor: `resident:${residentId}`,
            data: { messageId, reason: 'reported again after resolution' },
          },
        });
      return { ticket, newReporter: !existing, reopened };
    });
  }

  /** assign_vendor tool. vendorId null = needs manual triage by the facility manager. */
  async assign(
    ticketId: string,
    vendorId: string | null,
    reason: string,
    category?: string,
  ) {
    const t = await this.db.ticket.update({
      where: { id: ticketId },
      data: {
        vendorId,
        status: vendorId ? 'ASSIGNED' : 'NEEDS_TRIAGE',
        routingReason: reason,
        ...(category ? { category } : {}),
      },
      include: { vendor: true },
    });
    await this.addEvent(
      ticketId,
      vendorId ? 'ASSIGNED' : 'NEEDS_TRIAGE',
      'agent',
      { vendorId, reason, category: category ?? null },
    );
    return {
      ticketId,
      vendorId,
      vendorName: t.vendor?.name ?? null,
      status: t.status,
    };
  }

  addEvent(
    ticketId: string,
    type: string,
    actor: string,
    data?: Record<string, unknown>,
  ) {
    return this.db.ticketEvent.create({
      data: { ticketId, type, actor, data: data as object | undefined },
    });
  }

  update(
    id: string,
    data: Parameters<PrismaService['db']['ticket']['update']>[0]['data'],
  ) {
    return this.db.ticket.update({
      where: { id },
      data,
      include: { vendor: true },
    });
  }

  /**
   * Tower notice board: open problems residents of a tower share (tower/floor
   * level in that tower, plus society-wide common areas). Flat-level tickets
   * are private and never listed. `joined` tells the UI whether this resident
   * is already on the ticket.
   */
  async towerBoard(towerId: string, residentId?: string) {
    const rows = await this.db.ticket.findMany({
      where: {
        isHistorical: false,
        status: { in: [...OPEN_STATUSES, 'RESOLVED'] },
        OR: [
          { towerId, scope: { in: ['TOWER', 'FLOOR'] } },
          { scope: 'COMMON' },
          // building hazards (gas, fire, live wire...) concern the whole tower
          // even when reported from one flat
          { towerId, safetyRisk: true },
        ],
        // personal-safety reports (abuse, violence, medical) stay private
        NOT: { safetyRisk: true, category: 'SECURITY' },
      },
      include: {
        vendor: { select: { name: true } },
        reporters: REPORTERS_PREVIEW,
      },
      orderBy: [{ priority: 'asc' }, { createdAt: 'desc' }],
      take: 20,
    });
    const joinedIds = new Set(
      residentId
        ? (
            await this.db.ticketReporter.findMany({
              where: { residentId, ticketId: { in: rows.map((r) => r.id) } },
              select: { ticketId: true },
            })
          ).map((r) => r.ticketId)
        : [],
    );
    return rows.map((t) => ({
      id: t.id,
      number: t.number,
      summary: t.summary,
      category: t.category,
      scope: t.scope,
      floor: t.floor,
      commonArea: t.commonArea,
      status: t.status,
      safetyRisk: t.safetyRisk,
      priority: t.priority,
      reporterCount: t.reporterCount,
      vendorName: t.vendor?.name ?? null,
      expectedBy: t.eta ?? t.slaDueAt,
      createdAt: t.createdAt,
      lastReportedAt: t.lastReportedAt,
      reporters: t.reporters,
      joined: residentId ? joinedIds.has(t.id) : false,
    }));
  }

  async get(id: string) {
    const t = await this.db.ticket.findUnique({
      where: { id },
      include: {
        vendor: true,
        asset: true,
        reporters: {
          include: {
            resident: { select: { id: true, name: true, flatId: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
        events: { orderBy: { createdAt: 'asc' } },
        messages: {
          select: {
            id: true,
            text: true,
            createdAt: true,
            residentId: true,
            status: true,
            similarity: true,
            parseSource: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!t) throw new NotFoundException(`ticket ${id} not found`);
    return t;
  }

  getOrThrow(id: string) {
    return this.db.ticket.findUniqueOrThrow({
      where: { id },
      include: { vendor: true },
    });
  }

  list(filter: {
    status?: string;
    vendorId?: string;
    residentId?: string;
    includeClosed?: boolean;
    includeHistorical?: boolean;
  }) {
    return this.db.ticket.findMany({
      where: {
        isHistorical: filter.includeHistorical ? undefined : false,
        status: filter.status
          ? filter.status
          : filter.includeClosed
            ? undefined
            : { not: 'CLOSED' },
        vendorId: filter.vendorId,
        reporters: filter.residentId
          ? { some: { residentId: filter.residentId } }
          : undefined,
      },
      include: {
        vendor: { select: { id: true, name: true } },
        reporters: REPORTERS_PREVIEW,
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 200,
    });
  }

  async reporterParticipants(ticketId: string): Promise<Participant[]> {
    const rs = await this.db.ticketReporter.findMany({
      where: { ticketId },
      select: { residentId: true },
    });
    return rs.map((r) => residentParticipant(r.residentId));
  }

  isOpen(status: string) {
    return (OPEN_STATUSES as readonly string[]).includes(status);
  }
}
