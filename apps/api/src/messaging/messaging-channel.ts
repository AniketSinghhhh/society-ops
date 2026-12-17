import type { Participant } from '../common/domain.js';

export interface OutboundMessage {
  to: Participant;
  text: string;
  ticketId?: string | null;
  /** Channel-agnostic extras, e.g. quick-reply buttons. */
  meta?: Record<string, unknown>;
}

export interface DeliveryReceipt {
  channel: string;
  id: string;
  deliveredAt: Date;
}

/**
 * Anything that can deliver a message to a participant. Today only the
 * in-app simulated inbox; a WhatsApp Cloud API or SMS channel implements the
 * same interface and is selected per participant in MessagingService.
 */
export interface MessagingChannel {
  readonly name: string;
  send(msg: OutboundMessage): Promise<DeliveryReceipt>;
}

export const MESSAGING_CHANNELS = Symbol('MESSAGING_CHANNELS');
