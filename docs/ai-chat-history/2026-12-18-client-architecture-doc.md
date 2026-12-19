# Client architecture doc

Claude Code session `979c1603` · 2026-12-18 14:37 → 2026-12-18 15:09 UTC

Exported with `scripts/export-chat-history.mjs`. Tool calls are shown as one-line summaries; their output is left out. Secrets are redacted.

---

### 🧑 User · 2026-12-18 14:37 UTC

Could you please tell me, like, first of all, the subject? I want to know the things like that we are utilizing into this, right? And for example, what are the libraries we are utilizing? For front-end and back-end, what are we using? Then after that, an architecture where it says like this is how it is working, where is it is, how long we are utilizing. Then we are build an agent to can we connect like MCP with this, when we can connect, and how we can use this. All the things I want, and also I want to know referral to the like basically where you have utilized these things, what I basically use to explain to the to the client.

**🤖 Claude:**

I'll put this together as a shareable page you can walk the client through. First I'll pull the exact libraries and versions from the project.

- used claude-artifacts: guide
- ran: List API and web dependencies with versions

**🤖 Claude:**

The audience is a client, so I'll make this a shareable doc. Loading the doc-creation tool:

- used claude-artifacts: create_from_type
- used claude.ai Claude Docs: batch

**🤖 Claude:**

Your doc is open with the outline: https://claude.ai/artifact/For7AEsc6jEky6WFNaB5Z1. Next I'll read the editing and diagram guides, then fill each section.

- used claude.ai Claude Docs: guide (×2)

**🤖 Claude:**

Filling the summary first:

- used claude.ai Claude Docs: update

**🤖 Claude:**

Now the technology stack tables:

- used claude.ai Claude Docs: update

**🤖 Claude:**

Next, the AI agent section:

- used claude.ai Claude Docs: update

**🤖 Claude:**

Next, the MCP section:

- used claude.ai Claude Docs: update

**🤖 Claude:**

Next, the code reference:

- used claude.ai Claude Docs: update

**🤖 Claude:**

Next, design choices and reliability:

- used claude.ai Claude Docs: update

**🤖 Claude:**

Prose sections are done. Now the architecture diagram:

- used claude.ai Claude Docs: batch

**🤖 Claude:**

Taking a screenshot to check how it renders:

- used claude.ai Claude Docs: read

**🤖 Claude:**

The architecture diagram renders cleanly. Last section: the end-to-end complaint flow.

- used claude.ai Claude Docs: batch
- used claude.ai Claude Docs: read

**🤖 Claude:**

I've written the client overview as a doc you can share: **[SocietyOps: technology and architecture overview](https://claude.ai/artifact/For7AEsc6jEky6WFNaB5Z1)**. It's written for the client, in plain language, and it's private to you until you share it.

1. **What SocietyOps is:** a short summary of what it does for residents, the facility manager, vendors and the committee.
2. **Technology stack:** four tables (frontend, backend, AI, infrastructure) listing each library, its version and what it does in this project. The main pieces are React and Tailwind for the UI, NestJS for the server, Prisma with Postgres, BullMQ with Redis for queues, LangGraph and LangChain for the agent, and Groq plus a local embedding model for the AI.
3. **Architecture:** a diagram of the three layers: the web app, the NestJS server with the agent at its centre, and Postgres, Redis and the AI models underneath.
4. **How a complaint flows:** a diagram from the resident's message to the closed ticket, covering duplicates, safety, missed deadlines and reopening.
5. **The AI agent:** the six tools it uses, and which tasks the AI handles versus which follow fixed rules.
6. **Connecting through MCP:** none of this is built yet; the section explains how it would work in two directions.
   - **SocietyOps as an MCP server:** a manager could ask Claude "what's overdue in Tower B?". The section lists which existing parts of the code each MCP tool would reuse and the build steps.
   - **SocietyOps as an MCP client:** the agent would call other systems, such as a calendar, accounting or email.
7. **Where each piece lives in the code:** a table mapping each feature to its files and the technology used there.
8. **Design choices and reliability:** why each technology was chosen, the test results (98.8% category accuracy, 100% of safety issues caught) and the current limitations.

Two things to check before sending it to the client:
- **Not built yet:** MCP, sign-in and the real WhatsApp connection are all described as future work. Make sure the client knows that.
- **Repository link:** the code section links to your GitHub repository. Remove the link if the client shouldn't see the repo.

### 🧑 User · 2026-12-18 15:06 UTC

I want to know, like, first of all, how to start this, and also make sure into the document you have provided all the things like what are the files where the agent lies, then which LLM we are utilizing, which embedding model we are using, if we are utilizing any, and why do we require embeddings and all those things. With that, I also require like what are the evals you have written and how you are validating those. Other than that, the thing I require, like, once I'll sign up, which PostgreSQL, if you are utilizing the same PostgreSQL, like what are you using as a database? I just wanted to know first of all that, and it's do we have any it's like credentials If yes, then have you written the migration that will migrate and will let us help to run these things? Why we are using Docker and all those things. Also, I wanted to know. And with that, I also wanted to know, like, how to log in with what. Basically, we have 3 roles. So how to log in with what if you will just pull up any help me with pull up with any login and all those things, that will be helpful.

### 🧑 User · 2026-12-18 15:07 UTC

I want to know, like, first of all, how to start this, and also make sure into the document you have provided all the things like what are the files where the agent lies, then which LLM we are utilizing, which embedding model we are using, if we are utilizing any, and why do we require embeddings and all those things. With that, I also require like what are the evals you have written and how you are validating those. Other than that, the thing I require, like, once I'll sign up, which PostgreSQL, if you are utilizing the same PostgreSQL, like what are you using as a database? I just wanted to know first of all that, and it's do we have any it's like credentials If yes, then have you written the migration that will migrate and will let us help to run these things? Why we are using Docker and all those things. Also, I wanted to know. And with that, I also wanted to know, like, how to log in with what. Basically, we have 3 roles. So how to log in with what if you will just pull up any help me with pull up with any login and all those things, that will be helpful.


\

**🤖 Claude:**

I'll check how the eval and the role identities work, so the doc describes them accurately.

- ran: Read eval method, dataset makeup, identity handling
- used claude.ai Claude Docs: read
- ran: Inspect eval dataset format
- ran: Check safety case count and test file list
- used claude.ai Claude Docs: update

**🤖 Claude:**

Filling in getting started:

- used claude.ai Claude Docs: update
- ran: Find participant ids and vendor names

**🤖 Claude:**

Filling in roles and sign-in:

- used claude.ai Claude Docs: update

**🤖 Claude:**

Checking the vendor categories against the code:

- ran: Check vendor categories in society config

**🤖 Claude:**

A few of the vendor descriptions were slightly off. Correcting the table:

- used claude.ai Claude Docs: update

**🤖 Claude:**

Next, the agent's files:

- used claude.ai Claude Docs: update

**🤖 Claude:**

Next, the AI models and embeddings:

- used claude.ai Claude Docs: update
- ran: Check migrate script and migration contents

**🤖 Claude:**

Next, the database, credentials, migrations and Docker:

- used claude.ai Claude Docs: update

**🤖 Claude:**

Next, tests and evaluation:

- used claude.ai Claude Docs: update

**🤖 Claude:**

Checking the test descriptions against the actual test names:

- ran: List e2e test names and ETA test cases

**🤖 Claude:**

The end-to-end description mentioned reopening, which isn't in that test. Replacing it with the test's real 11 checks:

- used claude.ai Claude Docs: update

**🤖 Claude:**

I've added everything you asked for to **[SocietyOps: technology and architecture overview](https://claude.ai/artifact/For7AEsc6jEky6WFNaB5Z1)**. Here are short answers to each question.

**How to start.** Make sure Docker Desktop is running, then from the repository root:
```bash
docker compose up -d
pnpm install
pnpm --filter api prisma:migrate
pnpm seed
pnpm dev:api      # terminal 1
pnpm dev:web      # terminal 2 → open http://localhost:5180
```

**Logging in with the 3 roles.** There is no login or password in this build. Use the switcher in the header:
- **Resident:** pick a tower and a flat. The default is `R-B-1203` (flat 1203, Tower B), and there are 600 residents to choose from.
- **Facility manager:** just click it. The committee's inbox is on the same screen.
- **Vendor:** pick one of the 8 vendors. The default is `V-AQUA` (water and plumbing); the doc lists all 8 and what each handles.

A real sign-in isn't built yet. The doc describes what production would need: OTP for residents, a login for the manager and committee, and per-job links for vendors.

**Database and credentials.**
- **Which Postgres:** PostgreSQL 16 with pgvector, running in Docker on port **5433**. It is separate from the Postgres 17 already installed on your Mac (port 5432) and doesn't touch it.
- **Database credentials:** user `society`, password `society`, database `societyops`. They're set in `docker-compose.yml` and are only meant for local use. A real server needs its own strong password.
- **Groq API key:** this is the only real secret. It lives in `apps/api/.env`, which is never committed.

**Migrations.** Yes, the migration is written: `apps/api/prisma/migrations/20261217092626_init/migration.sql`. `prisma:migrate` applies it: it turns on pgvector, creates 16 tables and adds the similarity indexes. `pnpm seed` then loads the demo society.

**Why Docker.** It gives you Postgres with pgvector already installed (installing pgvector by hand is the usual sticking point), the same versions on every machine, one command to start, and no clash with other databases.

**AI and embeddings.**
- **Main model:** `openai/gpt-oss-120b` on Groq, with `qwen/qwen3.8-27b` as the fallback. Both are set in `.env`, not in the code.
- **Embedding model:** `multilingual-e5-small`, running locally on the server.
- **Why embeddings:** they let the system recognise that "No water in B tower", "paani nahi aa raha" and "पानी नहीं आ रहा है" are the same problem, so 30 complaints become one ticket.

**Where the agent lives.** In `apps/api/src/agent/`. The main files are `graph.ts` (the steps), `tools.ts` (the six tools) and `agent.service.ts` (runs it for each event); the doc lists the rest with what each holds.

**Evals.** The evaluation runs 100 labelled messages through the same code the live system uses and compares each result with its correct answer. It scores category accuracy, duplicate detection (precision and recall), safety detection, and whether spam or injection ever became a ticket. There are also 90 unit tests and an 11-step end-to-end test. The doc explains how each measure is calculated and lists the test files.
