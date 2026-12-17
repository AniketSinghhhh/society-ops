import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  DeliveryReceipt,
  MessagingChannel,
  OutboundMessage,
} from './messaging-channel.js';

/** Simulated WhatsApp: messages land in ChatMessage, which the web UI renders as chats. */
@Injectable()
export class InAppChannel implements MessagingChannel {
  readonly name = 'in-app';

  constructor(private readonly prisma: PrismaService) {}

  async send(msg: OutboundMessage): Promise<DeliveryReceipt> {
    const row = await this.prisma.db.chatMessage.create({
      data: {
        channel: this.name,
        participant: msg.to,
        direction: 'OUT',
        text: msg.text,
        ticketId: msg.ticketId ?? null,
        meta: (msg.meta ?? undefined) as object | undefined,
      },
    });
    return { channel: this.name, id: row.id, deliveredAt: row.createdAt };
  }
}
