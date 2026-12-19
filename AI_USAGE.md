# AI usage in SocietyOps

How AI was used to build this project: which tools, what for, and which parts are AI-generated versus my
own work.

Two related documents:
- [docs/AI_TOOLS.md](docs/AI_TOOLS.md): config folders, AI services and MCP/tool integrations.
- [docs/ai-chat-history/](docs/ai-chat-history/): the exported chat sessions.

How the *product* uses AI at runtime is covered in the README, under "Tradeoffs" and "Where the LLM is NOT used".

## Tools

| Tool | What I used it for |
| --- | --- |
| claude.ai chat | Choosing the problem to build and setting up my Mac development environment, before any code |
| Claude Code (VS Code extension, Claude Opus 5.5) | Writing the application code, seed data, tests, evaluation and documentation from my prompts. It also ran the app, tests and lint and fixed what failed. |
| Groq API (`openai/gpt-oss-120b`, fallback `qwen/qwen3.8-27b`) | Used *by the app* to read complaints and vendor updates and to write the weekly summary. Not a development tool. |
| Transformers.js with `Xenova/multilingual-e5-small` | Used *by the app* for local embeddings (duplicate detection). Not a development tool. |

No other AI assistants and no project-level MCP servers were used. Details are in docs/AI_TOOLS.md.

## How I worked with Claude Code

1. **Spec.** I wrote one detailed prompt covering:
   - the problem and users;
   - the existing setup and the versions not to change;
   - the features and edge cases to demo;
   - the architecture constraints: rules-first routing, LLM only for language, a BullMQ queue with a rate
     limit and a fallback model, then keyword rules, and model names only from env;
   - the security rules: never print or commit `.env`;
   - the quality bar: tests, an eval and docs;
   - a 10-phase plan.
2. **Phases.** Claude Code built it one phase at a time. After each phase it ran the app and the tests,
   checked `git status` for secrets, committed, and pushed. Commits `cb66119` to `f94ef06` are these phases.
3. **Decisions along the way.** When something needed a decision, Claude Code asked me. For example,
   Postgres clashed with a local install on port 5432, and I chose to move Docker to 5433.
4. **Review and testing.** I ran the app myself, clicked through the three role views, and sent changes
   back as prompts:
   - the resident chat didn't refresh when switching tower;
   - the UI showed too many internals (LLM provider, agent trace, similarity scores), which I wanted
     replaced with a simple step tracker;
   - the demo data was too large, and I narrowed it to 4 towers with 5 residents each;
   - I asked how repeat failures after a closed ticket are handled.
5. **Write-ups.** Claude Code also wrote a client-facing overview doc and these AI-usage docs from my
   instructions.

## What I did vs. what AI generated

### My work

- **Problem and scope.** I picked RWA complaint handling, decided it should be an operations system and
  not a chatbot, and chose which features and edge cases matter.
- **Architecture direction and tradeoffs:**
  - rules-first routing, with the LLM only where language understanding is needed;
  - a queue with a rate limit, a fallback model and then rule-based fallback, so nothing is lost when the
    free tier runs out;
  - local embeddings with pgvector;
  - event-driven processing with BullMQ.
- **Environment setup.** The scaffold commit `f7cb078` is mine:
  - pnpm workspace;
  - `nest new` for the API (which also brought NestJS Observe, linked with `npx @nestjs/observe link`);
  - Vite React app;
  - Prisma 7 config with the pg adapter;
  - docker-compose with pgvector and Redis;
  - the `allowBuilds` list, including `onnxruntime-node` for Transformers.js.
- **Model and provider choice.** Groq, `openai/gpt-oss-120b` as primary, `qwen/qwen3.8-27b` as fallback,
  e5-small for embeddings, plus the API keys and `.env` values.
  - In my local `.env` I set `LLM_MAX_RPS=1` instead of the 0.5 default to fit my Groq limits. `.env` is
    not committed.
- **Testing, reviewing and debugging.** I tested the flows by hand, reviewed the output, debugged setup
  problems (ports, Docker, the Postgres conflict), and decided what to change.

### AI-generated (Claude Code), then reviewed by me

- Almost all application code after the scaffold:
  - the NestJS modules in `apps/api/src`: intake, dedupe, routing, SLA, vendors, messaging, insights,
    the LangGraph agent and its tools, LlmService, embeddings;
  - the web views and components in `apps/web/src`.
- Prisma schema, migration (including the pgvector HNSW indexes) and the seed data.
- The prompts the app sends to the LLM (`apps/api/src/intake/prompts.ts`, insight summary) and the
  keyword-rule fallback.
- The tests: 90 unit tests and the lifecycle e2e test with a fake LLM.
- The 110-message evaluation dataset and harness (10 critical scenarios added later).
- The docs:
  - README, VIDEO_NOTES;
  - CLAUDE.md, AGENTS.md, GEMINI.md, the Cursor rule;
  - this file and docs/AI_TOOLS.md;
  - the redaction script.

Every commit after the scaffold carries a `Co-Authored-By: Claude` trailer. I didn't hand-edit committed
code beyond the scaffold; my changes went in through prompts.

## Where AI got things wrong

Not everything the AI produced was right the first time. These were caught by me, by the tests and eval,
or by Claude Code checking its own output:

- **Tower switch didn't refresh the chat.** I found it while testing; fixed.
- **Too much internal detail in the UI.** I asked for it to be removed; fixed.
- **Blank resident and vendor pages.** A React effect returned a Promise. Claude Code caught it from
  headless-browser screenshots; fixed.
- **Eval dataset remap mistake.** Moving the eval dataset to towers A–D first broke some incident labels.
  Caught when the eval was re-run; fixed.
- **Repeat failures after a ticket is closed are not linked to the old ticket.** The duplicate window is
  also 24 hours even for open tickets. I raised the question and this is known; not fixed yet.
- **The eval is biased.** It was written by the same AI that wrote the keyword rules, so the rules-only
  numbers are optimistic. This is stated in the README.

## Git history

The full commit history is kept as it happened, with no squashing or rewriting. The AI docs were added at
the end as separate small commits.
