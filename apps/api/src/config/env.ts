import { z } from 'zod';

const num = (d: number) => z.coerce.number().default(d);

/** Validated environment. Model names are never hardcoded: they come only from here. */
export const envSchema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: num(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  QUEUE_PREFIX: z.string().default('societyops'),
  WORKERS_ENABLED: z.stringbool().default(true),

  LLM_PROVIDER: z.enum(['groq', 'mistral']).default('groq'),
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().optional(),
  GROQ_FALLBACK_MODEL: z.string().optional(),
  MISTRAL_API_KEY: z.string().optional(),
  MISTRAL_CHAT_MODEL: z.string().optional(),
  /** Reasoning effort sent to the primary Groq model for intake parsing ("" disables). */
  LLM_INTAKE_REASONING_EFFORT: z.string().default('low'),
  /** Queue limiter: chat jobs per second (Groq free tier is per-minute limited). */
  LLM_MAX_RPS: num(0.5),
  LLM_ATTEMPTS: num(3),
  LLM_BACKOFF_MS: num(2000),
  LLM_REQUEST_TIMEOUT_MS: num(30000),
  LLM_WAIT_TIMEOUT_MS: num(90000),

  EMBED_MODEL: z.string().default('Xenova/multilingual-e5-small'),
  EMBED_DIMENSIONS: num(384),

  DEDUPE_SIM_THRESHOLD: num(0.88),
  DEDUPE_FASTPATH_THRESHOLD: num(0.95),
  DEDUPE_WINDOW_HOURS: num(24),
  CLARIFY_CONFIDENCE: num(0.55),
  AUTO_CLOSE_HOURS: num(48),
  RECURRING_MIN_FAILURES: num(3),
  RECURRING_WINDOW_DAYS: num(30),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    // Report only variable names, never values.
    const names = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid environment variables: ${names}`);
  }
  return parsed.data;
}
