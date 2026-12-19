# AI chat history

Important prompts and conversations from building SocietyOps. See [AI_USAGE.md](../../AI_USAGE.md) for
how AI was used overall, and [AI_TOOLS.md](../AI_TOOLS.md) for the tools and integrations.

## Index

**Before coding (claude.ai)**

- [claude-ai-summary.md](claude-ai-summary.md): choosing the problem, Mac setup and picking the LLM (Groq), written as a summary.

**Building it (Claude Code), in order**

| File | What happened |
|---|---|
| [2026-12-17-initial-build.md](2026-12-17-initial-build.md) | The full build spec prompt, a port question (Docker moved to 5433), and the build itself: schema and migrations, LLM queue, intake, dedupe, routing, SLA, agent graph. |
| [2026-12-17-running-the-app.md](2026-12-17-running-the-app.md) | How to run the project and open the UI. |
| [2026-12-18-client-architecture-doc.md](2026-12-18-client-architecture-doc.md) | A client-facing document on the stack, architecture, agent and MCP, then extended with setup, roles, models, database, tests and evals. |
| [2026-12-18-frontend-not-reachable.md](2026-12-18-frontend-not-reachable.md) | "localhost:5180 can't be reached": the web dev server wasn't running; restarted it. |
| [2026-12-19-tower-switch-chat-refresh.md](2026-12-19-tower-switch-chat-refresh.md) | Fix: changing tower in the resident view now switches the resident and refreshes the chat. |
| [2026-12-19-recurring-problem-question.md](2026-12-19-recurring-problem-question.md) | Question: what happens when a closed problem comes back. Explained the behaviour and options. |
| [2026-12-19-smaller-seed-and-simpler-ui.md](2026-12-19-smaller-seed-and-simpler-ui.md) | Seed cut to towers A–D with 5 residents each; model names and agent traces removed from screens; ticket step tracker added. |
| [2026-12-19-ai-usage-docs.md](2026-12-19-ai-usage-docs.md) | AI instruction files, AI_TOOLS.md, this folder, the secret-redaction script and AI_USAGE.md. |
| [2026-12-19-tower-group-chat-question.md](2026-12-19-tower-group-chat-question.md) | Question: per-tower group chats vs private chats. Recommended private chats plus a tower notice board. |
| [2026-12-19-duplicates-race-conditions-notice-board.md](2026-12-19-duplicates-race-conditions-notice-board.md) | Simultaneous reports get one ticket number (location-level lock, related categories), plus a tower notice board with "Me too". |
| [2026-12-19-closing-rules-and-reporter-names.md](2026-12-19-closing-rules-and-reporter-names.md) | Residents can confirm a fix to close a ticket; a different problem opens a new ticket; reporter names shown; chat send errors fixed; data reset. |
| [2026-12-19-critical-priority-and-helpdesk.md](2026-12-19-critical-priority-and-helpdesk.md) | Critical / High / Medium / Low priority rules, life-risk detection, tap-to-call help desk and 112, tower safety alerts. |
| [2026-12-19-critical-eval-scenarios.md](2026-12-19-critical-eval-scenarios.md) | 10 critical scenarios added to the eval; found and fixed emergencies merging into normal tickets; both evals re-run. |

## How these files were made

All the Claude Code work happened in one long session (the log was summarised automatically a few times as
it grew). [`scripts/export-chat-history.mjs`](../../scripts/export-chat-history.mjs) reads that session's
`.jsonl` log from `~/.claude/projects/` and splits it into one file per topic. It keeps the prompts and
replies as plain text, turns each tool call into one line (`ran: pnpm test`, `edited: apps/api/...`) and
leaves out tool output and the automatic summaries. The conversation that produced this export is not
included. The raw `.jsonl` logs are never committed (see `.gitignore`).

```bash
node scripts/export-chat-history.mjs --until "need to finish the chat history part"
```

## Secrets are redacted

API keys were pasted into a chat at one point. Before anything in this folder is committed, run:

```bash
node scripts/redact-secrets.mjs docs/ai-chat-history          # redacts in place
node scripts/redact-secrets.mjs docs/ai-chat-history --check  # must report 0 before committing
```

The script replaces these with `[REDACTED]`:

- Anthropic, OpenAI-style (`sk-`), Groq (`gsk_`), Hugging Face (`hf_`), GitHub, AWS, Google and Slack keys
- Groq org ids
- Bearer tokens
- Passwords inside URLs
- `*_KEY` / `*_SECRET` / `*_TOKEN` / `*_PASSWORD` values
- Secret-looking JSON fields

It prints where it found something, never the value. Read the files once more by eye before committing:
pattern matching can miss a key in an unusual format.
