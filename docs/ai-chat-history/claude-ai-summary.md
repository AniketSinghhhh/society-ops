# claude.ai chat summary (before coding)

Used claude.ai before starting the build for two things.

Choosing the problem: read through the Build at Damco challenge page and went through a few ideas. First was a government form helper (needed document uploads, dropped it), then an interview prep coach (felt too generic, every AI app does this). Settled on SocietyOps because society complaint chaos is a real everyday problem here and it's a workflow system, not a chatbot. Asked Claude to turn the idea into a detailed build prompt for Claude Code.

Mac setup: step by step terminal setup for the monorepo, Homebrew, nvm, pnpm, NestJS, Vite, Docker with pgvector and Redis. Fixed a bunch of issues on the way: Node 20 too old for Nest CLI 12, pnpm build-script approvals, an accidental Prisma 8 prerelease (pinned back to 7 and rewrote prisma.config.ts), docker compose plugin not found until Docker Desktop was opened.

LLM choice: started with Ollama, then tried Mistral free tier (needed a plan activated), finally went with Groq free tier. llama-3.3-70b was retired, so picked openai/gpt-oss-120b with qwen as fallback. Embeddings run locally with transformers.js so no extra API key.

The full claude.ai chat isn't included because API keys were pasted in it at one point (those keys have been revoked).
