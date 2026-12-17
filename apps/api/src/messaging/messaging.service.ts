import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Participant } from '../common/domain.js';
import {
  MESSAGING_CHANNELS,
  type DeliveryReceipt,
  type MessagingChannel,
  type OutboundMessage,
} from './messaging-channel.js';

@Injectable()
export class MessagingService {
  private readonly log = new Logger(MessagingService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(MESSAGING_CHANNELS) private readonly channels: MessagingChannel[],
  ) {}

  /** Channel selection lives here; per-participant preferences would plug in. */
  private channelFor(_to: Participant): MessagingChannel {
    return this.channels[0];
  }

  async send(msg: OutboundMessage): Promise<DeliveryReceipt> {
    const receipt = await this.channelFor(msg.to).send(msg);
    this.log.debug(`→ ${msg.to}: ${msg.text.slice(0, 80)}`);
    return receipt;
  }

  async sendMany(
    to: Participant[],
    text: string,
    extra: Omit<OutboundMessage, 'to' | 'text'> = {},
  ) {
    return Promise.all(
      [...new Set(to)].map((p) => this.send({ to: p, text, ...extra })),
    );
  }

  /** Record a message a participant sent us (shown in their chat thread). */
  recordInbound(
    from: Participant,
    text: string,
    ticketId?: string | null,
    meta?: Record<string, unknown>,
  ) {
    return this.prisma.db.chatMessage.create({
      data: {
        participant: from,
        direction: 'IN',
        text,
        ticketId: ticketId ?? null,
        meta: meta as object | undefined,
      },
    });
  }

  thread(participant: string, limit = 200) {
    return this.prisma.db.chatMessage
      .findMany({
        where: { participant },
        orderBy: { createdAt: 'desc' },
        take: limit,
      })
      .then((rows) => rows.reverse());
  }
}
