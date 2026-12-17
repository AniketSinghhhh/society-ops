export const QUEUES = {
  /** Every chat-model call, rate limited to stay inside the provider's free tier. */
  LLM: 'llm',
  /** Agent events: inbound messages, vendor updates, SLA breaches, feedback, auto-close. */
  AGENT: 'agent',
  /** Delayed SLA / escalation / auto-close timers. */
  SLA: 'sla',
  /** Weekly insights. */
  INSIGHTS: 'insights',
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];
