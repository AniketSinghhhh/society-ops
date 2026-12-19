# SocietyOps: notes for working on this repo

Agentic operations system for an Indian housing society (RWA). Resident complaints in English, Hindi or
Hinglish become tracked, routed and escalated work orders. README.md has the product overview, diagrams
and demo script; this file is the practical "how to work here" part.

## Layout

pnpm workspace, two apps:

- `apps/api` is NestJS 12 (ESM), Prisma 7, BullMQ, LangChain/LangGraph. Modules live in `src/<module>/`:
  - `intake`: parse messages
  - `tickets`: tickets and dedupe
  - `routing`
  - `sla`: timers and escalation
  - `vendors`
  - `messaging`
  - `insights`
  - `agent`: LangGraph graph, tools, audit
  - `llm`: LlmService, embeddings
  - `demo`
- `apps/web` is Vite + React 19 + Tailwind v4 + react-query. It has three role views: `src/views/`.
- `apps/api/prisma/` holds the schema, migrations and `seed.ts`. `apps/api/eval/` is the 100-message evaluation.
- `apps/api/AGENTS.md` (from `nest new`) has NestJS-specific notes. The skill folders under `apps/api/.agents`,
  `.claude`, `.cursor` and `.devin` were added by `nest new` and `prisma skills sync`: see docs/AI_TOOLS.md.

## Run it

```bash
docker compose up -d                 # Postgres 16 + pgvector on host port 5433, Redis 7 on 6379
pnpm install
cp apps/api/.env.example apps/api/.env   # fill in GROQ_API_KEY, GROQ_MODEL, GROQ_FALLBACK_MODEL
pnpm --filter api prisma:migrate     # prisma migrate deploy
pnpm seed                            # wipes and reseeds: towers A-D, 5 residents each, 8 vendors, history
pnpm dev:api                         # http://localhost:4000/api (watch mode)
pnpm dev:web                         # http://localhost:5180 (proxies /api to 4000)
```

Ports are deliberate. 5433 avoids a local Postgres on 5432; 4000 and 5180 (strictPort) avoid other apps.

Checks: `pnpm test` (unit), `pnpm test:e2e` (needs a migrated and seeded `societyops_test` database; see
README), `pnpm lint`, `pnpm build`. `pnpm eval -- --rules-only` runs the eval without calling Groq.

## Conventions

- **Secrets:** never commit `apps/api/.env`, and never print or log its values. Keep `.env.example` in
  sync with variable names only. Check `git status` before every commit.
- **Model names:** read them from env only (`GROQ_MODEL`, `GROQ_FALLBACK_MODEL`, `EMBED_MODEL`), never hardcoded.
- **LLM calls:** go through `LlmService.structured()` only. It queues the call on the BullMQ `llm` queue
  (rate-limited by `LLM_MAX_RPS`), retries 429/5xx with backoff, then tries the fallback model.
  Callers must handle failure with the keyword rules.
  - Structured output uses Zod schemas in `src/llm/schemas.ts`. Use `.nullable()`, not `.optional()`.
- **Where the LLM is used:** reading text, plus the weekly summary. Routing, SLA, escalation, closing and
  every number in insights are plain code. The LLM never gets tools: graph nodes call the tools.
- **Embeddings:** local (transformers.js, e5-small, 384 dims), cached by normalized text. Vectors are
  `Unsupported("vector(384)")` in Prisma and are read and written with raw SQL. HNSW indexes are added by
  hand in the migration.
- **Prisma 7:** the `prisma-client` generator outputs to `src/generated/prisma` (ESM, `.js` extensions), and
  the client is built with `@prisma/adapter-pg` in `src/prisma/prisma.factory.ts`.
  - The datasource URL lives in `prisma.config.ts`, not the schema.
  - Change the schema, then run `prisma migrate dev` and `prisma generate`.
- **NestJS 12:**
  - ESM: relative imports end in `.js`.
  - Validate with Zod through `@Body({ schema })` / `@Query({ schema })`.
  - Never `import type` a class that is injected.
  - Run with the Nest CLI, not tsx (no decorator metadata); tsx is only for seed and eval scripts.
- **BullMQ:** use the shared `QueueService`, not `@nestjs/bullmq` decorators.
  - Job ids must not contain `:`; use `sla__<ticket>__<level>`.
  - SLA timers are delayed jobs; fast-forward is `job.promote()`.
- **Agent:** every event re-enters the same LangGraph graph; ticket state lives in Postgres. Node names
  must not equal state keys. Every node, tool and LLM call is written to the audit log.
- **Time:** IST helpers are in `src/common/time.ts`.
- **pnpm:** a new package that needs install scripts goes under `allowBuilds` in `pnpm-workspace.yaml` as
  `name: true` (no duplicate keys).
- **UI:** keep internals off the screens. No model names, agent traces or similarity scores; users see the
  ticket step tracker.
