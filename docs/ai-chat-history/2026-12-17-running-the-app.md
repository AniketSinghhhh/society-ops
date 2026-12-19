# Running the app

Claude Code session `979c1603` · 2026-12-17 12:25 → 2026-12-17 12:26 UTC

Exported with `scripts/export-chat-history.mjs`. Tool calls are shown as one-line summaries; their output is left out. Secrets are redacted.

---

### 🧑 User · 2026-12-17 12:25 UTC

how to run the project

**🤖 Claude:**

From the repo root, `society-ops`:

**One-time setup**
```bash
docker compose up -d                 # Postgres (port 5433) + Redis (port 6379)
pnpm install
pnpm --filter api prisma:migrate     # create the tables and vector indexes
pnpm seed                            # 6 towers, 600 flats, vendors, ~3 months of history
```
Docker Desktop has to be running first. Your `apps/api/.env` is already in place, so you can skip the copy step from the README.

**Every time you run it** (two terminals)
```bash
pnpm dev:api     # terminal 1 → API at http://localhost:4000/api
pnpm dev:web     # terminal 2 → open http://localhost:5180
```
The first API start downloads the embedding model (about 120 MB), so wait for the "embedding model loaded" log line before sending messages. Use the role switcher in the header to move between Resident, Facility manager and Vendor.

**Optional**
```bash
pnpm test        # unit tests
pnpm eval        # 100-message eval → apps/api/eval/report.md (add -- --rules-only to skip Groq)
pnpm seed        # run again any time to wipe live data and start fresh
```
For a lighter reset, use **Facility manager → Demo controls → ↺ Reset demo**. It clears live tickets but keeps the seeded history.

**If something fails**
- **Port already in use (4000 or 5180):** another app is holding the port. Stop it, or change `PORT` in `apps/api/.env`. The web port is fixed in `apps/web/vite.config.ts`.
- **Database connection error:** check that `docker compose ps` shows Postgres running, and that `DATABASE_URL` in `.env` uses port **5433**, not 5432.

### 🧑 User · 2026-12-17 12:26 UTC

how to like launch frontend and see UI and all

**🤖 Claude:**

The UI needs both the API and the web app running.

**1. Start the database** (skip this if it's already running)
```bash
cd society-ops
docker compose up -d
```

**2. Start the API.** Open a terminal (in VS Code: Terminal → New Terminal) and run:
```bash
cd society-ops
pnpm dev:api
```
Leave it running and wait until you see `embedding model loaded`.

**3. Start the frontend.** Open a second terminal (the ➕ in the terminal panel) and run:
```bash
cd society-ops
pnpm dev:web
```
It prints `Local: http://localhost:5180/`.

**4. Open http://localhost:5180 in your browser.**

**Exploring the UI.** The header has three role tabs:
- **Resident:** pick a tower and a resident, then click a scenario chip above the chat (for example 💧 No water) or type your own complaint. Your tickets show on the right.
- **Facility manager:** the ticket board plus the yellow **Demo controls** bar (💥 burst of 30, ⏩ fast-forward SLA timers, LLM outage switch, ↺ reset). The tabs are Ticket board, Escalations, Insights, Agent trace and System. Click any ticket to open its details.
- **Vendor:** pick a vendor (e.g. V-AQUA) and open a job. Send updates like "parts aayenge kal subah" or "ho gaya", then switch back to Resident to see the notifications arrive.

The README's "Demo script" section has a full click-path. To stop everything, press `Ctrl+C` in both terminals.

If you've never run the setup on this machine, run `pnpm install`, `pnpm --filter api prisma:migrate` and `pnpm seed` once before step 2.
