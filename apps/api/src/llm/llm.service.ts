import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChatGroq } from '@langchain/groq';
import { ChatMistralAI } from '@langchain/mistralai';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { UnrecoverableError, type Job } from 'bullmq';
import { QueueService } from '../queues/queue.service.js';
import { QUEUES } from '../queues/queue-names.js';
import { LLM_TASKS, type LlmTask, type LlmTaskOutput } from './schemas.js';
import {
  SimulatedProviderError,
  classifyLlmError,
  isRetryable,
  type LlmErrorKind,
} from './llm-errors.js';

export interface LlmPrompt {
  system: string;
  user: string;
}

export interface LlmCallOptions {
  /** BullMQ priority: 1 = highest (safety), larger = lower. */
  priority?: number;
  /** How long the caller waits for the queued call before using its rule fallback. */
  waitMs?: number;
  /** Ask the primary model for low reasoning effort (intake parsing). */
  lowReasoning?: boolean;
}

export type LlmOutcome<T> =
  | {
      ok: true;
      data: T;
      model: string;
      usedFallbackModel: boolean;
      latencyMs: number;
      attempts: number;
    }
  | { ok: false; reason: string; latencyMs: number };

interface LlmJobData {
  task: LlmTask;
  prompt: LlmPrompt;
  lowReasoning: boolean;
}

interface LlmJobResult {
  data: unknown;
  model: string;
  usedFallbackModel: boolean;
  latencyMs: number;
}

/** Provider errors can echo account identifiers; keep them out of logs and job records. */
export function redact(msg: string): string {
  return msg
    .replace(/org_[A-Za-z0-9]+/g, 'org_***')
    .replace(/(gsk|sk)[-_][A-Za-z0-9]{8,}/g, '$1_***');
}

export type OutageMode = 'none' | 'primary' | 'rate_limit' | 'all';

/**
 * All chat-model calls go through here. Calls are queued on BullMQ with a
 * limiter (LLM_MAX_RPS) so a burst of messages can't blow the free-tier
 * per-minute quota. Failure handling, in order:
 *   1. retryable errors (429/5xx/timeout) -> BullMQ retries with exponential backoff
 *   2. model_not_found / bad output / retries exhausted -> one try on GROQ_FALLBACK_MODEL
 *   3. still failing -> the caller gets { ok: false } and uses its rule-based fallback
 * The LLM only ever returns typed data: it holds no tools and cannot act.
 */
@Injectable()
export class LlmService implements OnModuleInit {
  private readonly log = new Logger(LlmService.name);
  private readonly provider: 'groq' | 'mistral';
  private readonly primaryModel?: string;
  private readonly fallbackModel?: string;
  private readonly attempts: number;
  private readonly backoffMs: number;
  private readonly requestTimeoutMs: number;
  private readonly waitTimeoutMs: number;
  private readonly maxRps: number;
  private readonly intakeReasoning: string;

  constructor(
    private readonly config: ConfigService,
    private readonly queues: QueueService,
  ) {
    this.provider = config.get('LLM_PROVIDER') ?? 'groq';
    this.primaryModel =
      this.provider === 'groq'
        ? config.get('GROQ_MODEL')
        : config.get('MISTRAL_CHAT_MODEL');
    this.fallbackModel =
      this.provider === 'groq' ? config.get('GROQ_FALLBACK_MODEL') : undefined;
    this.attempts = config.get<number>('LLM_ATTEMPTS') ?? 3;
    this.backoffMs = config.get<number>('LLM_BACKOFF_MS') ?? 2000;
    this.requestTimeoutMs =
      config.get<number>('LLM_REQUEST_TIMEOUT_MS') ?? 30000;
    this.waitTimeoutMs = config.get<number>('LLM_WAIT_TIMEOUT_MS') ?? 90000;
    this.maxRps = config.get<number>('LLM_MAX_RPS') ?? 0.5;
    this.intakeReasoning =
      config.get<string>('LLM_INTAKE_REASONING_EFFORT') ?? 'low';
  }

  onModuleInit() {
    // limiter: `max` jobs per `duration` ms. 0.5 rps -> 1 job / 2000 ms.
    const perJobMs = Math.max(1, Math.round(1000 / this.maxRps));
    this.queues.registerWorker(
      QUEUES.LLM,
      (job) => this.process(job as Job<LlmJobData>),
      {
        concurrency: 1,
        limiter: { max: 1, duration: perJobMs },
      },
    );
  }

  get configured(): boolean {
    const key =
      this.provider === 'groq'
        ? this.config.get('GROQ_API_KEY')
        : this.config.get('MISTRAL_API_KEY');
    return Boolean(key && this.primaryModel);
  }

  describe() {
    return {
      provider: this.provider,
      primaryModel: this.primaryModel ?? null,
      fallbackModel: this.fallbackModel ?? null,
      maxRps: this.maxRps,
      configured: this.configured,
    };
  }

  /** Queue a structured-output call and wait for it (bounded by waitMs). */
  async structured<T extends LlmTask>(
    task: T,
    prompt: LlmPrompt,
    opts: LlmCallOptions = {},
  ): Promise<LlmOutcome<LlmTaskOutput<T>>> {
    const t0 = Date.now();
    if (!this.configured)
      return { ok: false, reason: 'llm_not_configured', latencyMs: 0 };
    if (!this.queues.workersEnabled) return this.direct(task, prompt, opts);

    const queue = this.queues.queue(QUEUES.LLM);
    const job = await queue.add(
      task,
      {
        task,
        prompt,
        lowReasoning: Boolean(opts.lowReasoning),
      } satisfies LlmJobData,
      {
        attempts: this.attempts,
        backoff: { type: 'exponential', delay: this.backoffMs },
        priority: opts.priority,
        removeOnComplete: { count: 500 },
        removeOnFail: { count: 500 },
      },
    );
    try {
      const res = (await job.waitUntilFinished(
        this.queues.queueEvents(QUEUES.LLM),
        opts.waitMs ?? this.waitTimeoutMs,
      )) as LlmJobResult;
      const data = LLM_TASKS[task].parse(res.data) as LlmTaskOutput<T>;
      await this.bump(
        res.usedFallbackModel ? 'fallback_model_ok' : 'primary_ok',
      );
      return {
        ok: true,
        data,
        model: res.model,
        usedFallbackModel: res.usedFallbackModel,
        latencyMs: Date.now() - t0,
        attempts: job.attemptsMade + 1,
      };
    } catch (err) {
      // Timed out waiting: drop the job if it hasn't started so it doesn't burn quota later.
      const state = await job.getState().catch(() => 'unknown');
      if (state === 'waiting' || state === 'prioritized' || state === 'delayed')
        await job.remove().catch(() => undefined);
      await this.bump('failed');
      return {
        ok: false,
        reason: (err as Error).message,
        latencyMs: Date.now() - t0,
      };
    }
  }

  /** Same chain without the queue (eval script, WORKERS_ENABLED=false). Retries inline. */
  async direct<T extends LlmTask>(
    task: T,
    prompt: LlmPrompt,
    opts: LlmCallOptions = {},
  ): Promise<LlmOutcome<LlmTaskOutput<T>>> {
    const t0 = Date.now();
    if (!this.configured)
      return { ok: false, reason: 'llm_not_configured', latencyMs: 0 };
    for (let attempt = 0; attempt < this.attempts; attempt++) {
      try {
        const res = await this.execute(
          { task, prompt, lowReasoning: Boolean(opts.lowReasoning) },
          attempt,
          this.attempts,
        );
        return {
          ok: true,
          data: LLM_TASKS[task].parse(res.data) as LlmTaskOutput<T>,
          model: res.model,
          usedFallbackModel: res.usedFallbackModel,
          latencyMs: Date.now() - t0,
          attempts: attempt + 1,
        };
      } catch (err) {
        if (err instanceof UnrecoverableError)
          return { ok: false, reason: err.message, latencyMs: Date.now() - t0 };
        await new Promise((r) => setTimeout(r, this.backoffMs * 2 ** attempt));
      }
    }
    return {
      ok: false,
      reason: 'retries_exhausted',
      latencyMs: Date.now() - t0,
    };
  }

  /** Worker side. */
  private async process(job: Job<LlmJobData>): Promise<LlmJobResult> {
    return this.execute(
      job.data,
      job.attemptsMade,
      job.opts.attempts ?? this.attempts,
    );
  }

  private async execute(
    data: LlmJobData,
    attemptsMade: number,
    maxAttempts: number,
  ): Promise<LlmJobResult> {
    const t0 = Date.now();
    const outage = await this.getOutage();
    let kind: LlmErrorKind;
    try {
      if (outage === 'primary' || outage === 'all')
        throw new SimulatedProviderError(
          503,
          'simulated provider outage (demo switch)',
        );
      if (outage === 'rate_limit')
        throw new SimulatedProviderError(
          429,
          'simulated rate limit (demo switch)',
        );
      const out = await this.invoke(this.primaryModel!, data, true);
      return {
        data: out,
        model: this.primaryModel!,
        usedFallbackModel: false,
        latencyMs: Date.now() - t0,
      };
    } catch (err) {
      kind = classifyLlmError(err);
      this.log.warn(
        `primary model failed (${kind}) on ${data.task}, attempt ${attemptsMade + 1}/${maxAttempts}: ${redact((err as Error).message).slice(0, 160)}`,
      );
      if (kind === 'auth') throw new UnrecoverableError('llm auth failed');
      const lastAttempt = attemptsMade + 1 >= maxAttempts;
      if (isRetryable(kind) && !lastAttempt)
        throw new Error(
          `${kind}: ${redact((err as Error).message).slice(0, 200)}`,
        ); // BullMQ backoff + retry
    }

    // model_not_found, bad output, or retries exhausted: one try on the fallback model.
    if (!this.fallbackModel)
      throw new UnrecoverableError(
        `primary failed (${kind}); no fallback model configured`,
      );
    try {
      if (outage === 'all')
        throw new SimulatedProviderError(
          503,
          'simulated provider outage (demo switch)',
        );
      const out = await this.invoke(this.fallbackModel, data, false);
      this.log.warn(`served ${data.task} with fallback model`);
      return {
        data: out,
        model: this.fallbackModel,
        usedFallbackModel: true,
        latencyMs: Date.now() - t0,
      };
    } catch (err) {
      throw new UnrecoverableError(
        `primary (${kind}) and fallback (${classifyLlmError(err)}) failed`,
      );
    }
  }

  private async invoke(
    model: string,
    data: LlmJobData,
    isPrimary: boolean,
  ): Promise<unknown> {
    const schema = LLM_TASKS[data.task];
    const chat = this.buildModel(model, isPrimary && data.lowReasoning);
    // includeRaw=false: only the parsed structured output is returned; gpt-oss's
    // separate `reasoning` field is never read or stored.
    const runnable = chat.withStructuredOutput(schema, { name: data.task });
    return runnable.invoke([
      new SystemMessage(data.prompt.system),
      new HumanMessage(data.prompt.user),
    ]);
  }

  private buildModel(model: string, lowReasoning: boolean): BaseChatModel {
    if (this.provider === 'mistral') {
      return new ChatMistralAI({
        apiKey: this.config.get('MISTRAL_API_KEY'),
        model,
        temperature: 0,
        maxRetries: 0,
      }) as unknown as BaseChatModel;
    }
    return new ChatGroq({
      apiKey: this.config.get('GROQ_API_KEY'),
      model,
      temperature: 0,
      maxRetries: 0, // retries are owned by the queue
      timeout: this.requestTimeoutMs,
      ...(lowReasoning && this.intakeReasoning
        ? { reasoningEffort: this.intakeReasoning as 'low' }
        : {}),
    }) as unknown as BaseChatModel;
  }

  // ── demo switch + counters (Redis, so they're shared across workers) ──

  private key(k: string) {
    return `${this.config.get('QUEUE_PREFIX') ?? 'societyops'}:llm:${k}`;
  }

  async getOutage(): Promise<OutageMode> {
    return (
      ((await this.queues.redis.get(
        this.key('outage'),
      )) as OutageMode | null) ?? 'none'
    );
  }

  async setOutage(mode: OutageMode) {
    if (mode === 'none') await this.queues.redis.del(this.key('outage'));
    else await this.queues.redis.set(this.key('outage'), mode, 'EX', 3600);
  }

  async bump(
    stat:
      | 'primary_ok'
      | 'fallback_model_ok'
      | 'failed'
      | 'rule_fallback'
      | 'skipped_fastpath',
  ) {
    await this.queues.redis
      .hincrby(this.key('stats'), stat, 1)
      .catch(() => undefined);
  }

  async stats(): Promise<Record<string, number>> {
    const raw = await this.queues.redis.hgetall(this.key('stats'));
    return Object.fromEntries(
      Object.entries(raw).map(([k, v]) => [k, Number(v)]),
    );
  }
}
