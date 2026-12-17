/** Everything that can wake the agent. Each event re-enters the same LangGraph graph. */
export type AgentEvent =
  | { type: 'inbound_message'; messageId: string; clarifiesId?: string | null }
  | {
      type: 'vendor_update';
      ticketId: string;
      vendorId: string;
      text: string;
      chatMessageId: string;
    }
  | { type: 'sla_breach'; ticketId: string; level: number }
  | {
      type: 'resident_feedback';
      ticketId: string;
      residentId: string;
      text: string;
      verdict?: 'confirmed' | 'not_fixed' | null;
    }
  | { type: 'auto_close'; ticketId: string };

export type AgentEventType = AgentEvent['type'];

export function eventRef(e: AgentEvent): {
  ticketId?: string;
  messageId?: string;
} {
  if (e.type === 'inbound_message') return { messageId: e.messageId };
  return { ticketId: e.ticketId };
}
