import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Queue,
  QueueEvents,
  Worker,
  type Job,
  type WorkerOptions,
} from 'bullmq';
import { Redis } from 'ioredis';
import { QUEUES, type QueueName } from './queue-names.js';

type Handler = (job: Job) => Promise<unknown>;
interface Registration {
  name: QueueName;
  handler: Handler;
  opts: Partial<WorkerOptions>;
}

/**
 * Thin registry over BullMQ: one Queue/QueueEvents per name, workers started on
 * bootstrap (unless WORKERS_ENABLED=false, e.g. in tests and the eval script).
 */
@Injectable()
export class QueueService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(QueueService.name);
  private readonly connection: Redis;
  private readonly prefix: string;
  private readonly queues = new Map<string, Queue>();
  private readonly events = new Map<string, QueueEvents>();
  private readonly workers = new Map<string, Worker>();
  private readonly registrations: Registration[] = [];
  private started = false;
  readonly workersEnabled: boolean;

  constructor(config: ConfigService) {
    this.connection = new Redis(config.getOrThrow<string>('REDIS_URL'), {
      maxRetriesPerRequest: null,
    });
    this.prefix = config.get<string>('QUEUE_PREFIX') ?? 'societyops';
    this.workersEnabled = config.get<boolean>('WORKERS_ENABLED') ?? true;
    for (const name of Object.values(QUEUES)) this.queue(name);
  }

  get redis(): Redis {
    return this.connection;
  }

  queue(name: QueueName): Queue {
    let q = this.queues.get(name);
    if (!q) {
      q = new Queue(name, { connection: this.connection, prefix: this.prefix });
      this.queues.set(name, q);
    }
    return q;
  }

  queueEvents(name: QueueName): QueueEvents {
    let e = this.events.get(name);
    if (!e) {
      e = new QueueEvents(name, {
        connection: this.connection.duplicate(),
        prefix: this.prefix,
      });
      this.events.set(name, e);
    }
    return e;
  }

  registerWorker(
    name: QueueName,
    handler: Handler,
    opts: Partial<WorkerOptions> = {},
  ) {
    const reg = { name, handler, opts };
    this.registrations.push(reg);
    if (this.started) this.start(reg);
  }

  onApplicationBootstrap() {
    this.started = true;
    if (!this.workersEnabled) {
      this.log.warn('WORKERS_ENABLED=false: queue workers not started');
      return;
    }
    for (const r of this.registrations) this.start(r);
  }

  private start({ name, handler, opts }: Registration) {
    if (!this.workersEnabled || this.workers.has(name)) return;
    const worker = new Worker(name, handler, {
      connection: this.connection.duplicate(),
      prefix: this.prefix,
      ...opts,
    });
    worker.on('failed', (job, err) =>
      this.log.warn(
        `[${name}] job ${job?.id} failed (attempt ${job?.attemptsMade}): ${err.message}`,
      ),
    );
    worker.on('error', (err) =>
      this.log.error(`[${name}] worker error: ${err.message}`),
    );
    this.workers.set(name, worker);
    this.log.log(`worker started: ${name}`);
  }

  async counts() {
    const out: Record<string, Record<string, number>> = {};
    for (const [name, q] of this.queues)
      out[name] = await q.getJobCounts(
        'waiting',
        'active',
        'delayed',
        'failed',
        'completed',
        'prioritized',
      );
    return out;
  }

  async onModuleDestroy() {
    await Promise.allSettled([...this.workers.values()].map((w) => w.close()));
    await Promise.allSettled([...this.events.values()].map((e) => e.close()));
    await Promise.allSettled([...this.queues.values()].map((q) => q.close()));
    this.connection.disconnect();
  }
}
