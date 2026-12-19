# SocietyOps

An agentic operations system for Indian housing societies (RWAs). Residents send free-text
complaints in English, Hindi or Hinglish. SocietyOps turns them into **tracked, routed and
escalated work orders**, merges duplicates, chases vendors against SLAs, keeps every
reporter informed and tells the committee what keeps breaking.

It is **not a chatbot**. The LLM reads language. Deterministic code makes the decisions:
routing, SLAs, escalation and closing.

---

## The problem

A 600–1000 flat society runs on WhatsApp groups and a facility manager's phone:

- **Duplicates drown the signal.** When the pump trips, 40 people post "paani nahi aa raha".
  The manager can't tell 40 reports of one incident from 40 different problems.
- **Ownership is unclear.** Who handles lifts after 10 pm? Who calls the plumber?
- **Nobody closes the loop.** A vendor says "kal aayenge" to one person, and the other 39 never hear it.
- **SLAs exist only on paper.** Breaches are noticed at the AGM, not when they happen.
- **Safety gets lost in noise.** "Bachcha lift mein phas gaya" sits next to "garbage not collected".
- **Recurring failures are invisible.** The same lift fails every week, and every time it
  looks like a new complaint.

## What it does

| Capability | How |
|---|---|
| Intake | Message → `{category, location, urgency, safetyRisk, summary, confidence}` via Groq structured output (Zod). Low confidence → **one** clarifying question. Spam, abuse, irrelevant messages and prompt injection get a polite reply and are never routed. |
| Dedupe | Same (or related: water supply ↔ plumbing) category + same location bucket (tower / floor / flat / common area) + no asset conflict, then cosine similarity on a location-free issue phrase (pgvector, HNSW). Open tickets match at any age; resolved ones only within 24 h. A merge tells the resident "already reported, ticket #N, ETA X" and bumps the reporter count. |
| Tower notice board | Residents see the open tower-wide and common-area problems for their tower before reporting. "Me too" adds them to that ticket (as an audited agent event) and the chat confirms the ticket number. Flat-level tickets stay private. |
| Routing | A rules table (category → vendor, IST working hours, on-call). The LLM is used only when a category has no rule. |
| Priority | Stored as P1–P4, shown as **Critical / High / Medium / Low**. Critical = risk to life or body (person trapped in a lift, gas leak, fire/smoke, live wire, collapse, abuse or violence, medical emergency), fix within 30 min. High = essential service down for many (no water, lift down, power cut), 4 h. Medium = one flat affected (leak, blocked drain), 24 h. Low = cosmetic or convenience, 3 days. |
| Safety (Critical) | Regex **or** LLM can flag it → Critical, on-call vendor, immediate escalation to the manager, bypassing normal triage. The resident gets tap-to-call buttons for the help desk (`HELPDESK_PHONE`, placeholder by default) and 112; the header shows both on every screen. Building hazards are broadcast to every resident of the tower and pinned on its notice board. Reports of abuse, violence or a medical emergency also go to the committee but are **not** broadcast, so the person at risk is not exposed. A message that only insults staff is still "abusive" and never routed. |
| SLA and escalation | Delayed BullMQ jobs per ticket: vendor reminder → manager → committee. Each step notifies its target and all reporters. |
| Vendor loop | The vendor texts "parts aayenge kal subah" → status `AWAITING_PARTS`, ETA tomorrow 10:00 IST → every reporter notified. |
| Closing | Only after the vendor marks it resolved **and** a resident confirms, or 48 h pass with no reply. If a resident says "it's working now" before the vendor does (e.g. while awaiting parts), the agent asks "shall we close it?" and closes on "Yes". "Still not working" reopens the ticket with a fresh SLA. A closed ticket stays closed: the same problem later is a new ticket. |
| Weekly insights | SQL computes recurring failures, hotspots and vendor SLA performance; the LLM only writes the committee summary from those numbers. |
| Audit | Every graph node, tool call, LLM call and dedupe decision is stored in an audit log (`GET /api/agent/runs`). Users see a plain step tracker instead: Reported → Assigned → Work started → Fixed → Closed. |

---

## Architecture

```mermaid
flowchart LR
  subgraph Web["apps/web (Vite + React)"]
    R[Resident view<br/>WhatsApp-style chat]
    M[Facility manager view<br/>board · escalations · insights]
    V[Vendor view<br/>jobs + status chat]
  end

  subgraph API["apps/api (NestJS 12)"]
    IN[intake<br/>controller + parser]
    AG[agent<br/>LangGraph.js]
    TK[tickets<br/>+ dedupe]
    RT[routing<br/>rules table]
    SL[sla<br/>timers + escalation]
    VD[vendors<br/>update parser]
    MS[messaging<br/>MessagingChannel]
    IS[insights<br/>SQL + summary]
    LL[llm<br/>LlmService + embeddings]
  end

  subgraph Infra
    PG[(Postgres 16<br/>+ pgvector)]
    RD[(Redis 7<br/>BullMQ)]
    GQ[[Groq API<br/>primary + fallback model]]
    E5[[Local e5-small<br/>transformers.js]]
  end

  R & V -->|REST| IN & VD
  M -->|REST, 2 s polling| TK & IS & AG
  IN -->|agent queue| AG
  VD -->|agent queue| AG
  SL -->|delayed jobs fire → agent queue| AG
  AG --> TK & RT & SL & MS
  AG --> LL
  IS --> LL
  LL -->|llm queue, rate-limited| GQ
  LL --> E5
  TK & MS & AG --> PG
  AG & SL & LL & IS --> RD
```

**Modules (apps/api/src):**
- `intake`: parses messages and decides what kind of event each one is.
- `tickets`: tickets, reporters, events and the dedupe logic.
- `routing`: the rules table.
- `sla`: policies, timers and escalation.
- `vendors`: vendor jobs and status updates.
- `messaging`: the `MessagingChannel` interface plus the in-app "WhatsApp" channel.
- `insights`: weekly SQL insights and the summary.
- `agent`: the LangGraph graph, its tools and the audit log.
- `llm`: LlmService, the queue, embeddings and the cache.
- `demo`: burst, fast-forward, outage and reset controls.

### Event flow

Every input is **persisted first** and then becomes an event on the `agent` queue. The graph
is re-entered for each event; ticket state lives in Postgres, not in graph memory.

```mermaid
sequenceDiagram
  autonumber
  participant Res as Resident(s)
  participant API as intake
  participant Q as BullMQ (agent / llm / sla)
  participant G as Agent graph
  participant DB as Postgres + pgvector
  participant Ven as Vendor
  participant FM as Manager / Committee

  Res->>API: "Subah se paani nahi aa raha"
  API->>DB: save Message (RECEIVED)
  API->>Q: inbound_message
  Q->>G: parse (LLM via llm queue → fallback → rules)
  G->>G: safety_check
  G->>DB: dedupe (bucket + window + cosine)
  alt duplicate
    G->>DB: merge_ticket (+1 reporter)
    G->>Res: "Already reported, ETA 4 pm"
  else new
    G->>DB: create_ticket
    G->>Ven: assign_vendor (rules)
    G->>Q: schedule_sla (delayed job)
    G->>Res: "Ticket #1007 raised, plumber assigned"
  end
  Q-->>G: sla_breach (job fires)
  G->>FM: escalate vendor → manager → committee
  Ven->>API: "parts aayenge kal subah"
  API->>Q: vendor_update
  G->>Res: notify ALL reporters (status + ETA)
  Ven->>API: "ho gaya"
  G->>Res: "Is it fixed? YES / NO" + 48 h auto-close timer
  Res->>API: "haan"
  API->>Q: resident_feedback
  G->>DB: close (RESIDENT_CONFIRMED)
```

### Agent graph

Generated by LangGraph from the compiled graph (`GET /api/agent/graph`). Dotted edges are conditional.

```mermaid
graph TD;
  __start__ -.-> parse;
  __start__ -.-> sla_breach;
  __start__ -.-> vendor_update;
  __start__ -.-> resident_feedback;
  __start__ -.-> close;
  parse -.-> safety_check;
  safety_check -.-> reject;
  safety_check -.-> clarify;
  safety_check -.-> dedupe;
  dedupe -.-> merge_ticket;
  dedupe -.-> create_ticket;
  create_ticket --> route;
  route -.-> escalate_safety;
  route -.-> schedule_sla;
  escalate_safety --> schedule_sla;
  schedule_sla --> notify;
  merge_ticket --> notify;
  vendor_update -.-> request_feedback;
  vendor_update -.-> notify_reporters;
  resident_feedback -.-> close;
  resident_feedback -.-> reopen;
  notify --> __end__;
  clarify --> __end__;
  reject --> __end__;
  sla_breach --> __end__;
  notify_reporters --> __end__;
  request_feedback --> __end__;
  close --> __end__;
  reopen --> __end__;
```

The graph has six tools: `create_ticket`, `merge_ticket`, `assign_vendor`, `send_message`,
`schedule_sla` and `escalate`. They are typed LangChain tools (Zod schemas). **The LLM never
gets the tools.** It returns typed data, and the graph's deterministic nodes decide which
tool to call. A prompt injection therefore has nothing to act with.

---

## Setup

Prerequisites: Node 22+, pnpm, Docker.

```bash
# 1. infrastructure (Postgres+pgvector on host port 5433, Redis on 6379)
docker compose up -d

# 2. dependencies
pnpm install

# 3. env: copy and fill in GROQ_API_KEY, GROQ_MODEL, GROQ_FALLBACK_MODEL
cp apps/api/.env.example apps/api/.env

# 4. database
pnpm --filter api prisma:migrate     # prisma migrate deploy (creates pgvector + HNSW indexes)
pnpm seed                            # 4 towers (A–D), 5 residents each, 18 assets, 8 vendors, rules, ~3 months history

# 5. run (two terminals)
pnpm dev:api                         # http://localhost:4000/api
pnpm dev:web                         # http://localhost:5180
```

The first API start downloads the e5-small embedding model (~120 MB, cached afterwards).

**Ports:** Postgres is published on **5433** (not 5432), so it doesn't clash with a local
Postgres. The API listens on **4000** and the web app on **5180** (strict). Vite proxies `/api` to 4000.

**Other commands:**

```bash
pnpm test        # unit tests (dedupe, routing rules, SLA scheduler, escalation chain, fallback categoriser, ETA parsing…)
pnpm test:e2e    # full lifecycle integration test against a separate societyops_test DB, mocked LlmService
pnpm eval        # 110 labelled messages → apps/api/eval/report.md  (add -- --rules-only to skip Groq)
pnpm lint
pnpm build
```

The e2e test expects a database named `societyops_test`, migrated and seeded:

```bash
docker compose exec postgres createdb -U society societyops_test
DATABASE_URL=postgresql://society:society@localhost:5433/societyops_test pnpm --filter api exec prisma migrate deploy
DATABASE_URL=postgresql://society:society@localhost:5433/societyops_test pnpm --filter api exec tsx prisma/seed.ts
```

### Configuration

All model names come from env and are never hardcoded. See [apps/api/.env.example](apps/api/.env.example).

| Variable | Purpose |
|---|---|
| `LLM_PROVIDER` | `groq` (default) or `mistral`; one LlmService, provider switch |
| `GROQ_MODEL` / `GROQ_FALLBACK_MODEL` | primary and fallback chat models |
| `LLM_MAX_RPS` | queue limiter for chat calls (default 0.5 per second) |
| `EMBED_MODEL` / `EMBED_DIMENSIONS` | local embedding model (384 dims) |
| `DEDUPE_SIM_THRESHOLD` (0.88), `DEDUPE_FASTPATH_THRESHOLD` (0.95), `DEDUPE_WINDOW_HOURS` (24) | dedupe tuning |
| `CLARIFY_CONFIDENCE` (0.55), `AUTO_CLOSE_HOURS` (48) | intake and closing |

---

## Demo script (~8 minutes)

Open http://localhost:5180. The role switcher is in the header. Start with
**Facility manager → Demo controls → ↺ Reset demo**. Seed history stays.

1. **Basic intake (Hinglish).** Open **Resident** (e.g. a Tower B resident) and click the chip
   **💧 No water (Hinglish)**. The reply shows the ticket number, the assigned vendor and the
   SLA. The ticket card appears on the right.
2. **Duplicate.** Switch to another Tower B resident and type *"B tower mein water supply band hai"*.
   The reply says it was already reported, with the ETA, and the reporter count goes to 2.
3. **Different tower is not merged.** Pick a **Tower C** resident and send the same water
   complaint. A separate ticket is created.
4. **Burst.** Open **Facility manager → Demo controls**, choose tower **D** and click
   **💥 Simulate burst**. Every resident of Tower D reports "no water" within about 10 s, in
   different languages, and one ticket ends up with all of them as reporters.
5. **Safety.** As a resident, click **🚨 Child stuck in lift**. The result is P1 with a
   SAFETY badge, the on-call lift vendor, and the manager alerted at once (see the
   **Escalations** tab and the manager's inbox).
6. **SLA miss → escalation chain.** On the board, click **⏩ Fast-forward SLA timers**
   repeatedly. The water ticket goes vendor reminder → **manager** → **committee**, and each
   step shows up in the Escalations tab and the residents' chat.
7. **Vendor loop.** Open **Vendor**, pick the plumbing vendor (V-AQUA) and open the Tower B job.
   Send *"motor jal gayi hai, parts aayenge kal subah"*. Status becomes **Awaiting parts**,
   the ETA is tomorrow 10:00, and every reporter is notified (check two residents' chats).
   Then send *"ho gaya, pump chalu hai"*. Status becomes **Resolved** and the residents get
   YES/NO buttons.
8. **Resident confirmation.** As a Tower B resident, tap **YES** (or type "haan ab paani aa raha hai").
   The ticket is **Closed (resident confirmed)**. Reply NO on another resolved ticket to see it **reopen**.
   Fast-forward again to show the 48 h auto-close.
9. **Spam, abuse and injection.** Use the chips **📢 Spam**, **😡 Abuse only** and
   **🛑 Injection**. Each gets a polite reply, no ticket is created and nothing is closed. Then
   send a real complaint that has an injection inside it. The ticket is created and flagged
   `containsInstructions`, and nothing else happens.
10. **Vague message.** **❓ Vague** ("its not working again") gets one clarifying question.
    Answer it ("lift in C tower") and the ticket is created.
11. **Groq down.** Simulate an outage from a terminal (there is no switch on screen):
    `curl -X POST localhost:4000/api/demo/llm-outage -H 'content-type: application/json' -d '{"mode":"all"}'`.
    Send a complaint: it is still ticketed by the keyword rules. `"mode":"primary"` uses the
    fallback model instead; `"mode":"none"` restores normal service.
12. **Insights.** Open **Insights → 📊 Run insights now**. Lift B2, Pump D and the main gate
    are recurring failures, and the lift vendor has the worst SLA rate. The numbers come
    from SQL; only the summary paragraph is LLM-written.
13. **Ticket tracker.** Click any ticket to see its progress: Reported → Assigned → Work started →
    Fixed → Closed, with the time of each step. The full agent audit (every node, tool call and LLM
    call) stays out of the UI; read it with `curl localhost:4000/api/agent/runs`.

---

## Tradeoffs

**Rules vs LLM routing.** Routing is policy (contracts, working hours, on-call rota), not
language. A rules table is auditable, instant, free and easy for a manager to change. The LLM is
consulted only when a category has no rule, and it can only pick a category that does have one.

**Embedding threshold.** Multilingual e5 scores are compressed: unrelated sentences still
score around 0.8, and "Tower B" dominates raw-text similarity. So dedupe applies **hard
filters first** (category, location bucket, time window, asset conflict), then compares
embeddings of a short, *location-free English issue phrase* ("no water supply"). In the eval
sweep with LLM issue phrases, 0.84–0.88 give the best F1 (about 90%); 0.88 is kept because it
has the highest precision of those (94%). At 0.90 recall drops to 79%. Precision is preferred to
recall, because a wrong merge hides a real problem, while a missed merge only costs a
manager a click.

**Local embeddings vs an API.** e5-small runs on the CPU through transformers.js. It is free,
has no rate limit, is multilingual (Devanagari and Hinglish), keeps resident text on the
box and takes milliseconds after warm-up. The costs are ~120 MB of download and lower
quality than large API models, which the hard filters compensate for. Embeddings of
identical normalised text are cached (LRU + table).

**Queue-based SLA vs cron.** Each ticket gets delayed BullMQ jobs with deterministic ids
(`sla__<ticket>__<level>`). They fire on time, survive restarts, are idempotent, are
cancelled on close, and "fast-forward" is just `job.promote()`. A cron that scans every
minute is simpler but fires late, re-scans everything and needs its own locking.

**pgvector vs a vector DB.** Candidates are first narrowed by SQL (category, bucket, window,
status), so similarity runs over a handful of rows that live next to the tickets. One
store, one transaction, HNSW indexes for the fast path. A dedicated vector DB would add
sync problems with no benefit at society scale.

**Where the LLM is NOT used:**
- vendor selection and working hours
- SLA due times and escalation steps
- closing and reopening tickets
- yes/no feedback
- the dedupe decision itself (the LLM only supplies the issue phrase)
- link and lottery spam rules
- the safety regexes (the LLM can only *add* a safety flag)
- every number in the insights report
- resident replies (templates)

**Free-tier rate limit and fallback.** All chat calls go through the `llm` BullMQ queue:
- A limiter (`LLM_MAX_RPS`, default 0.5/s) shapes the traffic.
- A 429 or 5xx is retried with exponential backoff.
- After repeated failure, or on `model_not_found`, the call is tried once on `GROQ_FALLBACK_MODEL`.
- If that fails too, the rule-based categoriser takes over.
- Safety-looking messages jump the queue (priority 1) and wait at most 8 s before using rules.
- The burst fast path means 30 identical complaints cost only a handful of LLM calls.

---

## Failure modes

| Failure | Behaviour |
|---|---|
| Groq rate-limited / 5xx | Exponential backoff → fallback model → rules. Every message is persisted before processing; nothing is lost. Demo: LLM outage switch. |
| Model removed (`model_not_found`) | Goes straight to the fallback model, no retries wasted. |
| API or worker crash mid-run | Events are BullMQ jobs with 3 attempts. Unfinished messages (`RECEIVED`/`PROCESSING`) are re-dispatched on boot. After the final failure the message is marked `FAILED` and the manager is told to handle it by hand. |
| Concurrent duplicates (burst) | A Redis lock per location bucket (not per category) serialises dedupe + create, so simultaneous reports of one incident get one ticket number even if the parser labels them differently. The e2e suite fires five reports at once and fails if the lock is removed. |
| Prompt injection | Text is escaped and wrapped as data, and the system prompt says it is untrusted. The LLM has no tools. Pure-instruction messages are rejected, and mixed ones are flagged `containsInstructions` but handled normally. |
| Spam / abuse | Rules plus the LLM's message kind. Pure spam or abuse gets a polite reply and is not routed. An angry message that also describes a problem is classed as a complaint and ticketed, and any safety risk overrides the kind. |
| Vague message | Exactly one clarifying question. The reply (within 30 min) is parsed together with the original, and the agent never asks twice; it proceeds with its best parse. |
| Vendor never replies | The SLA chain escalates to the manager, then the committee. Reporters are told at each step. |
| Resident never confirms | Auto-close after 48 h (`NO_RESPONSE`), recorded in the trace. |
| Embedding model can't load | The API fails at startup (by design: dedupe without embeddings would create duplicate tickets). |

---

## Evaluation

`pnpm eval` runs 110 labelled synthetic messages (English, Hinglish and Devanagari: complaints,
duplicates across towers, 20 critical safety cases (children trapped in lifts, gas leaks, fire and
smoke, sparking, a collapsed railing), spam, abuse and injection) through the real parser
and dedupe pipeline. It writes [apps/api/eval/report.md](apps/api/eval/report.md).

Latest run:

| Parser | Category acc. | Message-type acc. | Non-actionable wrongly routed | Vague → clarified | Safety recall | Safety false alarms | Dedupe P / R / F1 |
|---|---|---|---|---|---|---|---|
| LLM pipeline (production chain) | 98.9% | 100% | 0/13 | 3/3 | 100% (20/20) | 0 | 94.0% / 86.8% / 90.3% |
| Rule-based fallback only | 94.7% | 99.1% | 0/13 | 3/3 | 100% (20/20) | 0 | 91.9% / 86.8% / 89.3% |

On Groq's free tier, the "LLM pipeline" run was itself a mix: 86 messages were parsed by the primary model, 20 by the fallback model after rate limits, and 4 were caught by the spam rules. That is the degradation path working as designed. The one category miss is "smoke coming out of the electrical panel" (labelled fire, parsed as electrical); it was still flagged as a Critical safety case.

Adding the critical cases exposed a real bug: "kid stuck in lift 1" was merged into an open "lift 1 is making noise" ticket, so the emergency would have lost its Critical handling. An emergency report now only merges into another emergency ticket.

**Caveat:** I wrote both the dataset and the rules, so the rule-based numbers are optimistic.
Treat this as a regression harness, not a benchmark. Real resident messages would be the next step.

---

## Limitations and next steps

- **No auth.** The role switcher is for the demo. Next: OTP login per flat, and vendor
  links signed per job.
- **Simulated WhatsApp.** The `MessagingChannel` interface is in place. Next: a WhatsApp
  Business Cloud API channel with templates for out-of-window messages.
- **Replies are English-only templates.** Next: reply in the resident's language (it is already detected).
- **One resident's "yes" closes a multi-reporter ticket.** Next: a quorum, or closing only for
  the confirming flat and keeping the others open.
- **Safety favours recall.** "Lift stops between floors" is flagged as possible entrapment.
  This is deliberate, but it means some false alarms.
- **Single society.** The schema has no tenant id. Next: multi-society tenancy.
- **Eval set is synthetic and small.** Next: label real anonymised messages and track the
  metrics in CI.
- **Polling UI (2 s).** Next: SSE for live updates.
- **Insights are weekly and descriptive.** Next: predictive maintenance from failure
  intervals, and AMC renegotiation hints.

---

## How AI was used to build this

This project was built with AI assistance. Where to find the details:

- [AI_USAGE.md](AI_USAGE.md): tools used, and what was AI-generated vs done by hand
- [docs/AI_TOOLS.md](docs/AI_TOOLS.md): AI config folders, the AI services the app calls, MCP/tool integrations
- [docs/ai-chat-history/](docs/ai-chat-history/): exported chat sessions, with secrets redacted
- [CLAUDE.md](CLAUDE.md), [AGENTS.md](AGENTS.md), [GEMINI.md](GEMINI.md) and [.cursor/rules/](.cursor/rules/): instructions for AI coding agents
