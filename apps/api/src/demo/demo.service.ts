import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueueService } from '../queues/queue.service.js';
import { QUEUES } from '../queues/queue-names.js';
import { IntakeService } from '../intake/intake.service.js';

// Near-identical "no water" reports in the mix of languages residents actually use.
const BURST_VARIANTS = [
  'No water in {T} tower since morning',
  'no water!!',
  'Paani nahi aa raha',
  '{T} tower mein paani nahi aa raha',
  'pani nahi hai subah se',
  'Water supply band hai kya? Tap mein paani nahi',
  'No water supply in my flat',
  'पानी नहीं आ रहा है',
  'no water in taps since 7am',
  'Is there a water cut? No water in {T} block',
  'paani kab aayega? nahi aa raha',
  'NO WATER',
];

@Injectable()
export class DemoService {
  private readonly log = new Logger(DemoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    private readonly intake: IntakeService,
  ) {}

  /** Fire `count` near-identical complaints from distinct residents of one tower, spread over `spreadSeconds`. */
  async burst(towerId: string, count: number, spreadSeconds: number) {
    const residents = await this.prisma.db.resident.findMany({
      where: { flat: { towerId } },
      select: { id: true },
      orderBy: { flatId: 'asc' },
    });
    const pickedIdx = new Set<number>();
    while (pickedIdx.size < Math.min(count, residents.length))
      pickedIdx.add(Math.floor(Math.random() * residents.length));
    const picked = [...pickedIdx].map((i) => residents[i].id);
    picked.forEach((residentId, i) => {
      const text = BURST_VARIANTS[i % BURST_VARIANTS.length].replace(
        '{T}',
        towerId,
      );
      const at =
        i === 0
          ? 0
          : Math.round(
              (spreadSeconds * 1000 * i) / picked.length + Math.random() * 400,
            );
      setTimeout(() => {
        this.intake
          .receive(residentId, text)
          .catch((e: Error) =>
            this.log.error(`burst message failed: ${e.message}`),
          );
      }, at);
    });
    return { towerId, scheduled: picked.length, spreadSeconds };
  }

  /** Clear live (non-historical) activity and pending jobs; keeps master data, history and the embedding cache. */
  async reset() {
    for (const q of [QUEUES.SLA, QUEUES.AGENT, QUEUES.LLM])
      await this.queues
        .queue(q)
        .obliterate({ force: true })
        .catch(() => undefined);
    const db = this.prisma.db;
    await db.auditLog.deleteMany();
    await db.agentRun.deleteMany();
    await db.chatMessage.deleteMany();
    await db.message.deleteMany();
    await db.ticket.deleteMany({ where: { isHistorical: false } });
    await db.insightReport.deleteMany();
    return { ok: true };
  }
}
