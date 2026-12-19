# AI chat history

Important prompts and conversations from building SocietyOps. See [AI_USAGE.md](../../AI_USAGE.md) for
how AI was used overall, and [AI_TOOLS.md](../AI_TOOLS.md) for the tools and integrations.

## What's in this folder

- **Claude Code sessions:** exported with `/export` from the Claude Code VS Code extension. They cover the
  build: the initial spec prompt, the ten phases (schema and seed, LLM service and queue, intake and
  dedupe, routing and SLA, vendor loop, agent and audit, insights, frontend, tests and eval, docs), and
  later changes (UI simplification, smaller seed, client documentation, these AI docs).
- **claude.ai chat summary:** a short written summary of the claude.ai conversations used before coding,
  to choose the problem and set up the Mac development environment.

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
