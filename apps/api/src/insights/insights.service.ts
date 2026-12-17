import {
  Injectable,
  OnApplicationBootstrap,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service.js';
import { LlmService } from '../llm/llm.service.js';
import { QueueService } from '../queues/queue.service.js';
import { QUEUES } from '../queues/queue-names.js';
import { MessagingService } from '../messaging/messaging.service.js';
import type { InsightSummary } from '../llm/schemas.js';
import {
  hotspots,
  recurringFailures,
  vendorPerformance,
  volume,
} from './insights.queries.js';

export type InsightData = Awaited<ReturnType<InsightsService['compute']>>;

@Injectable()
export class InsightsService implements OnModuleInit, OnApplicationBootstrap {
  private readonly windowDays: number;
  private readonly minFailures: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly llm: LlmService,
    private readonly queues: QueueService,
    private readonly messaging: MessagingService,
    config: ConfigService,
  ) {
    this.windowDays = config.get<number>('RECURRING_WINDOW_DAYS') ?? 30;
    this.minFailures = config.get<number>('RECURRING_MIN_FAILURES') ?? 3;
  }

  onModuleInit() {
    this.queues.registerWorker(QUEUES.INSIGHTS, () => this.run('weekly'), {
      concurrency: 1,
    });
  }

  /** Weekly: Monday 09:00 IST. Idempotent upsert, so restarts don't duplicate it. */
  async onApplicationBootstrap() {
    if (!this.queues.workersEnabled) return;
    await this.queues
      .queue(QUEUES.INSIGHTS)
      .upsertJobScheduler(
        'weekly-insights',
        { pattern: '0 9 * * 1', tz: 'Asia/Kolkata' },
        { name: 'weekly', data: {} },
      );
  }

  async compute() {
    const db = this.prisma.db;
    const [recurring, spots, vendors, vol] = await Promise.all([
      recurringFailures(db, this.windowDays, this.minFailures),
      hotspots(db, this.windowDays, this.minFailures + 2),
      vendorPerformance(db, this.windowDays),
      volume(db),
    ]);
    return {
      windowDays: this.windowDays,
      minFailures: this.minFailures,
      recurring,
      hotspots: spots,
      vendors,
      volume: vol,
    };
  }

  async run(trigger: 'weekly' | 'manual') {
    const periodEnd = new Date();
    const data = await this.compute();
    const { summary, source } = await this.summarise(data);
    const report = await this.prisma.db.insightReport.create({
      data: {
        periodStart: new Date(
          periodEnd.getTime() - data.windowDays * 86_400_000,
        ),
        periodEnd,
        data: JSON.parse(JSON.stringify(data)),
        summary: summary as object,
        summarySource: source,
      },
    });
    if (trigger === 'weekly')
      await this.messaging.send({
        to: 'committee',
        text: `📊 Weekly ops summary: ${summary.headline}\n• ${summary.bullets.join('\n• ')}`,
        meta: { kind: 'insights', reportId: report.id },
      });
    return report;
  }

  private async summarise(
    data: InsightData,
  ): Promise<{ summary: InsightSummary; source: string }> {
    const facts = {
      windowDays: data.windowDays,
      recurringFailures: data.recurring.map((r) => ({
        asset: r.assetName,
        failures: r.failures,
        avgHoursToFix: r.avgHoursToFix,
      })),
      hotspots: data.hotspots.map((h) => ({
        tower: h.towerId ?? 'common',
        category: h.category,
        tickets: h.tickets,
      })),
      vendors: data.vendors
        .filter((v) => v.tickets > 0)
        .map((v) => ({
          vendor: v.vendorName,
          tickets: v.tickets,
          pctWithinSla: v.pctWithinSla,
          breached: v.breached,
          medianHoursToResolve: v.medianHoursToResolve,
          overdueNow: v.overdueNow,
        })),
      last7Days: data.volume,
    };
    const out = await this.llm.structured('insight_summary', {
      system:
        'You write a short weekly operations summary for the RWA committee of an Indian housing society. Use ONLY the numbers in the JSON provided; do not invent, recompute or estimate any figure. Order of bullets: one bullet per recurring failure (name each asset), then the vendor with the lowest pctWithinSla, then volume. Plain, direct English.',
      user: JSON.stringify(facts),
    });
    if (out.ok) return { summary: out.data, source: `llm:${out.model}` };
    await this.llm.bump('rule_fallback');
    return { summary: templateSummary(data), source: 'template' };
  }

  latest() {
    return this.prisma.db.insightReport.findFirst({
      orderBy: { createdAt: 'desc' },
    });
  }
}

/** Deterministic summary used when no LLM is available. */
export function templateSummary(d: InsightData): InsightSummary {
  const worst = d.vendors
    .filter((v) => v.resolved > 0 && v.pctWithinSla !== null)
    .sort((a, b) => (a.pctWithinSla ?? 0) - (b.pctWithinSla ?? 0))[0];
  const bullets = [
    ...d.recurring
      .slice(0, 3)
      .map(
        (r) =>
          `${r.assetName} failed ${r.failures} times in ${d.windowDays} days (avg ${r.avgHoursToFix ?? '?'}h to fix).`,
      ),
    ...(worst
      ? [
          `${worst.vendorName} resolved ${worst.pctWithinSla}% of ${worst.resolved} jobs within SLA (${worst.breached} breaches).`,
        ]
      : []),
    `${d.volume.last7} tickets in the last 7 days (${d.volume.prev7} the week before); ${d.volume.duplicatesMergedLast7} duplicate reports merged.`,
  ];
  return {
    headline: d.recurring.length
      ? `${d.recurring.length} assets failing repeatedly; review ${d.recurring[0].assetName}`
      : 'No recurring asset failures this period',
    bullets,
    recommendations: [
      ...(d.recurring[0]
        ? [`Commission a root-cause inspection of ${d.recurring[0].assetName}.`]
        : []),
      ...(worst && (worst.pctWithinSla ?? 100) < 70
        ? [`Review the AMC/SLA terms with ${worst.vendorName}.`]
        : []),
    ],
  };
}
