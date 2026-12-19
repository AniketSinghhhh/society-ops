# Duplicates race conditions notice board

Claude Code session `979c1603` · 2026-12-19 13:00 → 2026-12-19 13:08 UTC

Exported with `scripts/export-chat-history.mjs`. Tool calls are shown as one-line summaries; their output is left out. Secrets are redacted.

---

### 🧑 User · 2026-12-19 13:00 UTC

But that's the thing I'm talking about. If the two users at the very same time uh, basically raise the same ticket, so then check, first of all, do one more thing, add the checks related to this, that if same kind of problem is raised by two people, right? And also create a like tower broadcasting where they can put down the ticket as well, so that residents can see that okay, um, new ticket is created related to this, so that they won't raise issues related to that. And also if two user at the very same time um create the same issue, then prevent the race condition as well, because there might be possibilities that multiple user will start saying that hey, voter is not coming and this thing. So at that time it should work like that. If related ticket is already worked, basically already in created, then it should not create a ticket related to that and give them the same ticket number, basically that this is already created.

**🤖 Claude:**

I'll check how the code handles simultaneous reports today before changing anything.

- ran: Inspect lock usage in the agent graph
- read: apps/api/src/agent/graph.ts
- ran: Read merge reply and notify node
- read: apps/api/src/agent/graph.ts
- ran: Fire 5 simultaneous Tower C reports and list tickets
- ran: Inspect participant types and dedupe decision logic
- read: apps/api/src/tickets/dedupe.service.ts
- ran: Read dedupe node and tickets service outline
- ran: Read merge, dedupe decision, notify and messaging code
- ran: Inspect events, intake, tools and web structure
- ran: Read intake service/controller and graph parse/wiring
- ran: Read dispatcher and graph state
- ran: Check domain constants, dedupe tests, lock API
- ran: Check existing dedupe window tests and categories
- ran: cd apps/api/src; sed -n 70,125p tickets/dedupe.spec.ts
- ran: Apply dedupe lock, window and related-category changes plus tests

**🤖 Claude:**

Dedupe changes are in. Next, the "Me too" join as a new agent event, so it is audited like everything else:

- ran: Add join_ticket event, graph node and wiring
- ran: Inspect Message and Ticket models
- ran: Check tickets service imports
- ran: Add notice board and join endpoints, then type-check

**🤖 Claude:**

Backend type-checks. Now the web side:

- ran: Read resident view and API helpers
- ran: Look for formatting helpers and ticket card style
- ran: Add notice board types and hooks to web API
- ran: Create notice board component and add it to resident view

**🤖 Claude:**

Web compiles. Now e2e tests for concurrency and "Me too":

- ran: Read e2e test setup
- ran: Read existing dedupe e2e tests and fake LLM
- ran: Read fake intake parser and later tests
- edited: apps/api/test/lifecycle.e2e-spec.ts
- ran: Wire tickets service into e2e, type-check, run unit and e2e tests

**🤖 Claude:**

All green: 92 unit and 13 e2e. Next I'm checking that the concurrency test really depends on the lock: I'll break the lock briefly and expect the test to fail.

- ran: Temporarily break the lock to confirm the race test catches it, then restore

**🤖 Claude:**

Without the lock the test fails (several tickets get created), so it guards the race. Lock restored. Now lint and a live check against the running app:

- ran: Run lint, web type-check, git status, and query live notice board

**🤖 Claude:**

Fixing the lint warning with the existing `useNow` hook:

- ran: cd apps/web/src; cat lib/useNow.ts; 
- ran: Use useNow in notice board, re-lint, query live API
- ran: List live tickets and Tower B notices

**🤖 Claude:**

The live API serves the board. Next, the live race: five Tower C residents report at once through the real workers, and a Tower B resident presses "Me too":

- ran: Send 5 simultaneous live reports plus a Me-too, then check results

**🤖 Claude:**

Joins and merges work: 4 reporters on #1109 plus the Tower B "Me too". But R-C-101's report closed the old resolved ticket #1108 instead of joining. Checking the feedback classifier:

- ran: Read classifyFeedback rules
- ran: Inspect ticket 1108 history and R-C-101 chat

**🤖 Claude:**

#1108 was already closed earlier (in the UI), so that's not a bug. But R-C-101's new message doesn't appear. Checking whether it arrived:

- ran: Check ticket 1109 reporters and R-C-101 messages

**🤖 Claude:**

My script was at fault: zsh arrays start at 1, so R-C-101 got an empty text (rejected with a 400) and the others shifted by one. Sending R-C-101's Hindi message now:

- ran: Send the missing Hindi report and check the reply

**🤖 Claude:**

Works live. Now a screenshot of the resident screen:

- ran: cd scratchpad/; head -20 shot.mjs | grep -n "argv\|url\|localStorage" 
- ran: Check identity storage and take screenshot
- read: scratchpad/board.png

**🤖 Claude:**

The board renders. Next I'm updating the README so the docs match the new behaviour:

- ran: cd society-ops; grep -n "lock\|24h\|24 h\|window\|Me too\|notice" README.md | head -20
- ran: Read README context around dedupe
- ran: Run rules-only eval to see effect of dedupe changes
- ran: Run rules-only eval

**🤖 Claude:**

Same dedupe numbers as before (P 91.8%, R 86.7%). The run overwrote the saved report, which also holds the LLM run, so I'm restoring it:

- ran: Restore eval report and check eval dedupe logic

**🤖 Claude:**

The eval's candidate filter still matches exact categories. I'm updating it to mirror the agent:

- ran: Read eval dedupe simulation
- ran: Mirror related categories in eval and rerun rules-only

**🤖 Claude:**

Unchanged with the related categories as well. README edits:

- ran: Update README capability and failure-mode rows

**🤖 Claude:**

Final checks, a secret scan, then commit and push as before:

- ran: Re-run checks, stage, and scan staged diff for secrets
- ran: Commit and push to main

**🤖 Claude:**

If several residents report the same problem at the same moment, only one ticket is created now. Everyone else is added to it and gets a reply like "ℹ️ Already reported — you've been added to ticket #1109". Residents can also see their tower's open problems on a new notice board and press "Me too" instead of reporting again. All checks pass and the change is pushed to main.

**Same-problem checks and the race condition**
- **Why simultaneous reports can't create two tickets:** reports for the same place (a tower, floor or common area) now wait in line for each other. Each one checks for an existing ticket only after the previous one has finished. Before, this queue was per place *and* category, so if the AI labelled one "no water" message as Water Supply and another as Plumbing, both could create a ticket.
- **Water Supply and Plumbing now count as the same kind of problem** when they're in the same place. The wording still has to be similar enough, so "drain overflowing" won't be merged into "no water".
- **Open tickets match no matter how old they are.** Before, a ticket only matched if someone had reported it in the last 24 hours. The 24-hour limit now applies only to tickets marked fixed, so "still no water" after a fix reopens the old ticket.

**Tower notice board** (on the resident screen, above "My tickets")
- It lists open problems for the whole tower, a single floor, and the common areas. Each entry shows the ticket number, status, how many residents are affected, the vendor and the expected fix time. New tickets get a "NEW" tag.
- Problems inside one flat are private and never appear there.
- "🙋 Me too" adds the resident to that ticket, and the chat replies with the ticket number. It is recorded in the audit log like every other agent action. Residents who are already on a ticket see "✓ You're on this". Tickets from another tower or closed tickets can't be joined.

**Tests**
- Unit tests: 92 pass. End-to-end tests: 13 pass. Lint and the web type check are clean.
- A new end-to-end test sends five different "no water" messages at once and expects one ticket with 5 residents. I removed the queue on purpose and the test failed, so it really guards this case.
- Against the running app with the real AI model: five Tower C reports (English, Hinglish and Hindi) became one ticket, #1109, with 5 residents. A Tower B resident pressed "Me too" on #1107 and got the confirmation with the ticket number.
- The no-AI evaluation gives the same duplicate-detection scores as before. I didn't re-run the evaluation with the AI model, to avoid the extra API calls. If you want that run, it's `pnpm eval` without `--rules-only`.

I also updated the README. Nothing secret was staged in the commit.

You still haven't answered my earlier question: should a problem that comes back within about 7 days of being closed open a new ticket linked to the old one?
