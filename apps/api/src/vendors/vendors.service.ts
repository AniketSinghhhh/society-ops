import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { REPORTERS_PREVIEW } from '../tickets/tickets.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MessagingService } from '../messaging/messaging.service.js';
import { AgentDispatcher } from '../agent/agent-dispatcher.js';
import { vendorParticipant, OPEN_STATUSES } from '../common/domain.js';

@Injectable()
export class VendorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
    private readonly dispatcher: AgentDispatcher,
  ) {}

  async jobs(vendorId: string) {
    return this.prisma.db.ticket.findMany({
      where: {
        vendorId,
        isHistorical: false,
        status: { in: [...OPEN_STATUSES, 'RESOLVED'] },
      },
      include: { reporters: REPORTERS_PREVIEW },
      orderBy: [{ priority: 'asc' }, { slaDueAt: 'asc' }],
    });
  }

  /** A vendor texted us. Record it, then let the agent parse and act on it. */
  async receive(vendorId: string, text: string, ticketId?: string) {
    const vendor = await this.prisma.db.vendor.findUnique({
      where: { id: vendorId },
    });
    if (!vendor) throw new NotFoundException(`vendor ${vendorId} not found`);
    const me = vendorParticipant(vendorId);
    const ticket = ticketId
      ? await this.prisma.db.ticket.findFirst({
          where: { id: ticketId, vendorId },
        })
      : await this.prisma.db.ticket.findFirst({
          where: {
            vendorId,
            status: { in: [...OPEN_STATUSES] },
            isHistorical: false,
          },
          orderBy: { updatedAt: 'desc' },
        });
    const chat = await this.messaging.recordInbound(
      me,
      text,
      ticket?.id ?? null,
    );
    if (!ticket) {
      await this.messaging.send({
        to: me,
        text: 'We could not find an open job assigned to you for this update. Please reply on the job message.',
      });
      throw new BadRequestException('no open job for this vendor');
    }
    await this.dispatcher.dispatch({
      type: 'vendor_update',
      ticketId: ticket.id,
      vendorId,
      text,
      chatMessageId: chat.id,
    });
    return { routedAs: 'vendor_update', ticketId: ticket.id };
  }
}
