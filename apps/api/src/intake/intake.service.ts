import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { MessagingService } from '../messaging/messaging.service.js';
import { AgentDispatcher } from '../agent/agent-dispatcher.js';
import { residentParticipant } from '../common/domain.js';
import { normalizeText } from '../common/text.js';
import { classifyFeedback } from './rule-parser.js';

const CLARIFY_WINDOW_MS = 30 * 60_000;

@Injectable()
export class IntakeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
    private readonly dispatcher: AgentDispatcher,
  ) {}

  /**
   * Accept a resident message. It is persisted before anything else (so it is
   * never lost), then handed to the agent as an event. Which event is decided
   * deterministically:
   *  - a reply on a RESOLVED ticket (explicit reply, or yes/no text while a
   *    confirmation is pending)      -> resident_feedback
   *  - an answer to our clarifying question in the last 30 min -> inbound (with context)
   *  - anything else                  -> inbound_message
   */
  async receive(residentId: string, text: string, replyToTicketId?: string) {
    const resident = await this.prisma.db.resident.findUnique({
      where: { id: residentId },
    });
    if (!resident)
      throw new NotFoundException(`resident ${residentId} not found`);
    const me = residentParticipant(residentId);

    // Feedback on a resolved ticket?
    const pending = await this.prisma.db.ticket.findFirst({
      where: {
        status: 'RESOLVED',
        reporters: { some: { residentId } },
        ...(replyToTicketId ? { id: replyToTicketId } : {}),
      },
      orderBy: { resolvedAt: 'desc' },
    });
    if (pending) {
      const verdict = classifyFeedback(text);
      if (replyToTicketId || verdict !== 'unclear') {
        await this.messaging.recordInbound(me, text, pending.id, {
          kind: 'feedback',
        });
        await this.dispatcher.dispatch({
          type: 'resident_feedback',
          ticketId: pending.id,
          residentId,
          text,
          verdict: verdict === 'unclear' ? null : verdict,
        });
        return { routedAs: 'resident_feedback', ticketId: pending.id, verdict };
      }
    }

    // Answer to a clarifying question?
    const awaiting = await this.prisma.db.message.findFirst({
      where: {
        residentId,
        status: 'CLARIFY',
        processedAt: { gte: new Date(Date.now() - CLARIFY_WINDOW_MS) },
      },
      orderBy: { createdAt: 'desc' },
    });

    const message = await this.prisma.db.message.create({
      data: {
        residentId,
        text,
        normalizedText: normalizeText(text),
        clarifiesId: awaiting?.id ?? null,
      },
    });
    if (awaiting)
      await this.prisma.db.message.update({
        where: { id: awaiting.id },
        data: { status: 'CLARIFIED' },
      });
    await this.messaging.recordInbound(me, text, null, {
      messageId: message.id,
    });
    await this.dispatcher.dispatch({
      type: 'inbound_message',
      messageId: message.id,
      clarifiesId: awaiting?.id ?? null,
    });
    return {
      routedAs: awaiting ? 'clarification_answer' : 'inbound_message',
      messageId: message.id,
    };
  }

  /**
   * "Me too" on the tower notice board. Saved as a message first (like any
   * report), then the agent attaches the resident to that exact ticket and
   * replies with its number. Only tower/floor tickets of the resident's own
   * tower, or common-area tickets, can be joined.
   */
  async joinTicket(residentId: string, ticketId: string) {
    const resident = await this.prisma.db.resident.findUnique({
      where: { id: residentId },
      include: { flat: true },
    });
    if (!resident)
      throw new NotFoundException(`resident ${residentId} not found`);
    const ticket = await this.prisma.db.ticket.findUnique({
      where: { id: ticketId },
    });
    if (!ticket || ticket.isHistorical)
      throw new NotFoundException(`ticket ${ticketId} not found`);
    const shared =
      ticket.scope === 'COMMON' ||
      (ticket.scope !== 'FLAT' && ticket.towerId === resident.flat.towerId);
    if (!shared)
      throw new BadRequestException(
        'only tower-wide or common-area tickets can be joined',
      );
    if (ticket.status === 'CLOSED')
      throw new BadRequestException(`ticket #${ticket.number} is closed`);
    const text = `Me too: ${ticket.summary} (ticket #${ticket.number})`;
    const message = await this.prisma.db.message.create({
      data: {
        residentId,
        text,
        normalizedText: normalizeText(text),
        kind: 'complaint',
        parseSource: 'notice_board',
      },
    });
    await this.messaging.recordInbound(
      residentParticipant(residentId),
      text,
      ticket.id,
      { messageId: message.id, kind: 'me_too' },
    );
    await this.dispatcher.dispatch({
      type: 'join_ticket',
      ticketId: ticket.id,
      messageId: message.id,
    });
    return {
      routedAs: 'join_ticket',
      messageId: message.id,
      ticketId: ticket.id,
      ticketNumber: ticket.number,
    };
  }

  messageStatus(id: string) {
    return this.prisma.db.message.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        kind: true,
        ticketId: true,
        parseSource: true,
        parsed: true,
      },
    });
  }
}
