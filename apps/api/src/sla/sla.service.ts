import { Injectable, OnModuleInit } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueueService } from '../queues/queue.service.js';
import { QUEUES } from '../queues/queue-names.js';
import { AgentDispatcher } from '../agent/agent-dispatcher.js';
import { MessagingService } from '../messaging/messaging.service.js';
import { TicketsService } from '../tickets/tickets.service.js';
import {
  PRIORITY_LABEL,
  vendorParticipant,
  type Participant,
  type Priority,
} from '../common/domain.js';
import { fmtIst } from '../common/time.js';
import {
  autoCloseJobId,
  policyFor,
  slaJobId,
  type EscalationTarget,
} from './sla-policy.js';
import type { EscalateArgs, ScheduleSlaArgs } from '../agent/tools.js';

interface SlaJobData {
  ticketId: string;
  kind: 'escalation' | 'auto_close';
  level?: number;
}

const TARGET_LABEL: Record<EscalationTarget, string> = {
  VENDOR: 'vendor',
  MANAGER: 'facility manager',
  COMMITTEE: 'RWA committee',
};

/**
 * SLA timers are delayed BullMQ jobs (not a cron scan): each fires exactly at
 * its due time, survives restarts (it lives in Redis), has a deterministic id
 * per ticket+level (idempotent scheduling, easy cancel / fast-forward), and
 * when it fires it only emits an agent event — the agent decides what to do.
 * Handlers re-check ticket state, so a stale timer is a harmless no-op.
 */
@Injectable()
export class SlaService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    private readonly dispatcher: AgentDispatcher,
    private readonly messaging: MessagingService,
    private readonly tickets: TicketsService,
  ) {}

  onModuleInit() {
    this.queues.registerWorker(
      QUEUES.SLA,
      (job) => this.fire(job as Job<SlaJobData>),
      { concurrency: 4 },
    );
  }

  policies() {
    return this.prisma.db.slaPolicy.findMany();
  }

  private async fire(job: Job<SlaJobData>) {
    const { ticketId, kind, level } = job.data;
    if (kind === 'auto_close')
      await this.dispatcher.dispatch({ type: 'auto_close', ticketId });
    else
      await this.dispatcher.dispatch({
        type: 'sla_breach',
        ticketId,
        level: level ?? 0,
      });
    return { dispatched: kind };
  }

  /** schedule_sla tool. Re-scheduling the same timer replaces it. */
  async schedule(args: ScheduleSlaArgs) {
    const queue = this.queues.queue(QUEUES.SLA);
    const jobId =
      args.kind === 'auto_close'
        ? autoCloseJobId(args.ticketId)
        : slaJobId(args.ticketId, args.level ?? 0);
    const existing = await queue.getJob(jobId);
    if (existing) await existing.remove().catch(() => undefined);
    const delay = Math.max(0, new Date(args.at).getTime() - Date.now());
    await queue.add(
      args.kind,
      {
        ticketId: args.ticketId,
        kind: args.kind,
        level: args.level,
      } satisfies SlaJobData,
      {
        jobId,
        delay,
        removeOnComplete: true,
        removeOnFail: { count: 200 },
      },
    );
    await this.tickets.addEvent(
      args.ticketId,
      args.kind === 'auto_close' ? 'AUTO_CLOSE_SCHEDULED' : 'SLA_SCHEDULED',
      'agent',
      { at: args.at, level: args.level ?? null, jobId },
    );
    return { jobId, firesAt: args.at, delayMs: delay };
  }

  /** Remove every pending timer of a ticket (on resolve/close). */
  async cancelAll(
    ticketId: string,
    which: 'escalation' | 'auto_close' | 'all' = 'all',
  ) {
    const queue = this.queues.queue(QUEUES.SLA);
    const ids = [
      ...(which !== 'auto_close'
        ? [0, 1, 2, 3].map((l) => slaJobId(ticketId, l))
        : []),
      ...(which !== 'escalation' ? [autoCloseJobId(ticketId)] : []),
    ];
    let removed = 0;
    for (const id of ids) {
      const j = await queue.getJob(id);
      if (j && (await j.isDelayed())) {
        await j.remove().catch(() => undefined);
        removed++;
      }
    }
    return removed;
  }

  /** Demo control: fire pending timers now (one ticket, or all). */
  async fastForward(ticketId?: string) {
    const queue = this.queues.queue(QUEUES.SLA);
    const delayed = await queue.getDelayed(0, 1000);
    const targets = delayed.filter(
      (j) => !ticketId || j.data.ticketId === ticketId,
    );
    for (const j of targets) await j.promote();
    return {
      promoted: targets.map((j) => ({
        jobId: j.id,
        kind: j.data.kind,
        ticketId: j.data.ticketId,
        level: j.data.level ?? null,
      })),
    };
  }

  async pending(ticketId?: string) {
    const delayed = await this.queues.queue(QUEUES.SLA).getDelayed(0, 1000);
    return delayed
      .filter((j) => !ticketId || j.data.ticketId === ticketId)
      .map((j) => ({
        jobId: j.id,
        ...j.data,
        firesAt: new Date(j.timestamp + (j.opts.delay ?? 0)),
      }));
  }

  /** escalate tool: move the ticket up the chain and notify that level. */
  async escalate(args: EscalateArgs) {
    const t = await this.prisma.db.ticket.findUniqueOrThrow({
      where: { id: args.ticketId },
      include: { vendor: true },
    });
    const isBreach = /sla/i.test(args.reason);
    await this.prisma.db.ticket.update({
      where: { id: t.id },
      data: {
        escalationLevel: Math.max(t.escalationLevel, args.level),
        ...(isBreach && !t.slaBreachedAt ? { slaBreachedAt: new Date() } : {}),
      },
    });
    await this.tickets.addEvent(t.id, 'ESCALATED', 'agent', {
      level: args.level,
      target: args.target,
      reason: args.reason,
    });

    const head = `#${t.number} ${t.summary} [${PRIORITY_LABEL[t.priority as Priority] ?? t.priority}${t.safetyRisk ? ', SAFETY' : ''}] — ${t.reporterCount} reporter(s)`;
    const vendorLine = t.vendor
      ? `Vendor: ${t.vendor.name} (${t.vendor.phone}).`
      : 'No vendor assigned.';
    const to: Participant[] = [];
    let text: string;
    switch (args.target) {
      case 'VENDOR':
        if (t.vendorId) to.push(vendorParticipant(t.vendorId));
        else to.push('manager');
        text = `⏰ SLA reminder: ${head} was due ${fmtIst(t.slaDueAt)}. Please update status/ETA now — next escalation goes to the facility manager.`;
        break;
      case 'MANAGER':
        to.push('manager');
        text = `🔺 Escalated to you (level 2): ${head}. Reason: ${args.reason}. ${vendorLine} Due ${fmtIst(t.slaDueAt)}.`;
        break;
      case 'COMMITTEE':
        to.push('committee');
        text = `🔴 Committee escalation (level 3): ${head}. Reason: ${args.reason}. ${vendorLine} Open since ${fmtIst(t.createdAt)}.`;
        break;
    }
    await this.messaging.sendMany(
      [...to, ...((args.alsoNotify ?? []) as Participant[])],
      text,
      { ticketId: t.id, meta: { kind: 'escalation', level: args.level } },
    );
    return {
      ticketId: t.id,
      level: args.level,
      notified: [...new Set([...to, ...(args.alsoNotify ?? [])])],
      target: TARGET_LABEL[args.target],
    };
  }

  async policyForTicket(priority: string) {
    return policyFor(priority, await this.policies());
  }
}
