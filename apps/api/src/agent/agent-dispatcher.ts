import { Global, Injectable, Module } from '@nestjs/common';
import { QueueService } from '../queues/queue.service.js';
import { QUEUES } from '../queues/queue-names.js';
import { eventRef, type AgentEvent } from './agent-events.js';

/**
 * Enqueue agent events. Kept separate from AgentService so intake, vendors and
 * SLA can emit events without depending on the graph (and to avoid cycles).
 * Events are durable in Redis: if the worker is down, nothing is lost.
 */
@Injectable()
export class AgentDispatcher {
  constructor(private readonly queues: QueueService) {}

  async dispatch(
    event: AgentEvent,
    opts: { jobId?: string; priority?: number } = {},
  ) {
    const ref = eventRef(event);
    return this.queues.queue(QUEUES.AGENT).add(event.type, event, {
      jobId:
        opts.jobId ??
        (event.type === 'inbound_message' || event.type === 'join_ticket'
          ? `msg__${ref.messageId}`
          : undefined),
      priority: opts.priority,
      attempts: 3,
      backoff: { type: 'exponential', delay: 3000 },
      removeOnComplete: { count: 2000 },
      removeOnFail: { count: 2000 },
    });
  }
}

@Global()
@Module({ providers: [AgentDispatcher], exports: [AgentDispatcher] })
export class AgentDispatchModule {}
