# AGENTS.md

Instructions for AI coding agents (Codex, Devin, Cursor agents and others) working in this repo.

**The rules live in [CLAUDE.md](CLAUDE.md). Read it first and follow it.** It covers the layout, how to run
the apps, and the conventions. This file only repeats the rules that must never be broken, so the
copies can't drift:

1. Never commit `apps/api/.env`, and never print, log or paste its values. Keep `.env.example` names only.
2. Never hardcode model names; read them from env.
3. Every LLM call goes through `LlmService` (BullMQ `llm` queue, fallback model, then rules).
4. Run `pnpm lint` and `pnpm test` before committing. Don't squash or rewrite git history.

NestJS-specific guidance for the API is in [apps/api/AGENTS.md](apps/api/AGENTS.md).
