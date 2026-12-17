import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueueService } from '../queues/queue.service.js';
import { QUEUES } from '../queues/queue-names.js';
import { AuditService } from './audit.service.js';
import { AgentDispatcher } from './agent-dispatcher.js';
import { buildAgentGraph, type AgentDeps } from './graph.js';
import { RedisLock } from './locks.js';
import { eventRef, type AgentEvent } from './agent-events.js';
import { IntakeParserService } from '../intake/intake-parser.service.js';
import { EmbeddingService } from '../llm/embedding.service.js';
import { LlmService } from '../llm/llm.service.js';
import { DedupeService } from '../tickets/dedupe.service.js';
import { TicketsService } from '../tickets/tickets.service.js';
import { MessagingService } from '../messaging/messaging.service.js';
import { RoutingService } from '../routing/routing.service.js';
import { SlaService } from '../sla/sla.service.js';
import { VendorUpdateParserService } from '../vendors/vendor-update-parser.service.js';

@Injectable()
export class AgentService implements OnModuleInit, OnApplicationBootstrap {
  private readonly log = new Logger(AgentService.name);
  private agent!: ReturnType<typeof buildAgentGraph>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly dispatcher: AgentDispatcher,
    private readonly parser: IntakeParserService,
    private readonly embeddings: EmbeddingService,
    private readonly llm: LlmService,
    private readonly dedupe: DedupeService,
    private readonly tickets: TicketsService,
    private readonly messaging: MessagingService,
    private readonly routing: RoutingService,
    private readonly sla: SlaService,
    private readonly vendorParser: VendorUpdateParserService,
  ) {}

  onModuleInit() {
    const deps: AgentDeps = {
      db: this.prisma.db,
      audit: this.audit,
      tickets: this.tickets,
      messaging: this.messaging,
      parser: this.parser,
      embeddings: this.embeddings,
      dedupe: this.dedupe,
      lock: new RedisLock(
        this.queues.redis,
        this.config.get('QUEUE_PREFIX') ?? 'societyops',
      ),
      slaPolicies: () => this.prisma.db.slaPolicy.findMany(),
      bumpLlmStat: (s) => this.llm.bump(s),
      cfg: {
        clarifyConfidence:
          this.config.get<number>('CLARIFY_CONFIDENCE') ?? 0.55,
        autoCloseHours: this.config.get<number>('AUTO_CLOSE_HOURS') ?? 48,
      },
      route: (t, text) => this.routing.route(t, text),
      assignVendor: (a) =>
        this.tickets.assign(a.ticketId, a.vendorId, a.reason, a.category),
      scheduleSla: (a) => this.sla.schedule(a),
      escalate: (a) => this.sla.escalate(a),
      parseVendorUpdate: (text, t) => this.vendorParser.parse(text, t),
      cancelTimers: (id, which) => this.sla.cancelAll(id, which),
    };
    this.agent = buildAgentGraph(deps);
    this.queues.registerWorker(
      QUEUES.AGENT,
      (job) => this.process(job as Job<AgentEvent>),
      { concurrency: 4 },
    );
  }

  /** Re-dispatch messages that were accepted but never finished (crash, restart). */
  async onApplicationBootstrap() {
    if (!this.queues.workersEnabled) return;
    const stuck = await this.prisma.db.message.findMany({
      where: {
        status: { in: ['RECEIVED', 'PROCESSING'] },
        createdAt: { lt: new Date(Date.now() - 60_000) },
      },
      select: { id: true, clarifiesId: true },
      take: 500,
    });
    for (const m of stuck)
      await this.dispatcher.dispatch(
        {
          type: 'inbound_message',
          messageId: m.id,
          clarifiesId: m.clarifiesId,
        },
        { jobId: `msg__${m.id}__recover__${Date.now()}` },
      );
    if (stuck.length)
      this.log.warn(`re-dispatched ${stuck.length} unfinished messages`);
  }

  private async process(job: Job<AgentEvent>) {
    const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    try {
      return await this.run(job.data);
    } catch (e) {
      if (lastAttempt) await this.giveUp(job.data, e as Error);
      throw e;
    }
  }

  /** Run one event through the graph. Public for tests (no queue needed). */
  async run(event: AgentEvent) {
    const ref = eventRef(event);
    const run = await this.audit.startRun(event.type, ref);
    try {
      const final = await this.agent.graph.invoke(
        { event, runId: run.id, ticketId: ref.ticketId ?? null },
        { recursionLimit: 40 },
      );
      await this.audit.finishRun(run.id, 'DONE', final.outcome, final.ticketId);
      return {
        runId: run.id,
        outcome: final.outcome,
        ticketId: final.ticketId,
      };
    } catch (e) {
      await this.audit.finishRun(run.id, 'FAILED', (e as Error).message);
      throw e;
    } finally {
      await this.agent.cleanup(run.id);
    }
  }

  /** The compiled graph as Mermaid (rendered in the UI and README). */
  async mermaid(): Promise<string> {
    const g = await this.agent.graph.getGraphAsync({});
    return g.drawMermaid({ withStyles: false });
  }

  /** Retries exhausted: never drop a resident's message silently. */
  private async giveUp(event: AgentEvent, err: Error) {
    this.log.error(`agent gave up on ${event.type}: ${err.message}`);
    if (event.type === 'inbound_message') {
      const m = await this.prisma.db.message
        .update({ where: { id: event.messageId }, data: { status: 'FAILED' } })
        .catch(() => null);
      if (m)
        await this.messaging.send({
          to: 'manager',
          text: `⚠️ Could not auto-process a message from resident ${m.residentId}: "${m.text.slice(0, 200)}". Please triage manually.`,
        });
    } else {
      await this.messaging.send({
        to: 'manager',
        text: `⚠️ Agent failed handling ${event.type} for ticket ${'ticketId' in event ? event.ticketId : ''}: ${err.message.slice(0, 160)}`,
      });
    }
  }
}
