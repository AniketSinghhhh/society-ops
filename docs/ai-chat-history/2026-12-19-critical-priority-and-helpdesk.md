# Critical priority and helpdesk

Claude Code session `979c1603` · 2026-12-19 13:16 → 2026-12-19 13:22 UTC

Exported with `scripts/export-chat-history.mjs`. Tool calls are shown as one-line summaries; their output is left out. Secrets are redacted.

---

### 🧑 User · 2026-12-19 13:16 UTC

Also, set a rule for the priorities of the tickets, right? Basically, it will have a priority such as like critical, high, low, and then medium. Critical assigned to those when it says like any abuse happens, any kind of abuse, right? I don't want to name it right now, but yeah. And also things like gas leakage, or any child is like is stuck in a lift, or these kind of things where you see that it's an human risk, basically life risk, so it should be critical and should be resolved at the very same time. Add an help desk number as well. Add any static number for now, that when user click it will directly go to the to call that up, so that if any critical thing happen, when they'll mention it, will directly give them a number or a call something, so that it will help them, so that if any issue related to any issue with someone's life is in risk, so it will be taken care as soon as possible. And it should be also broadcast to all the tower people as well, so that they can see and respond accordingly.

**🤖 Claude:**

I'll start by reading how priority and safety detection work today.

- ran: Read safety rules, priority mapping and SLA policies
- ran: Read safety patterns, SLA table, escalation node and prompt
- ran: Read intake prompt, abusive rules, default urgencies, SLA table
- ran: Inspect abuse regex, rule parse kind logic, security routing
- ran: Read scope logic, rest of ruleParse, escalate args, app controller

**🤖 Claude:**

Now the code. First, the personal-safety rules in the rule parser:

- ran: Add personal-safety detection to rule parser
- ran: Try personal-safety detection on samples
- ran: Run sample detection with absolute import
- ran: Add priority labels/rules, faster critical SLA, prompt rules, helpdesk contacts
- ran: Add HELPDESK_PHONE name to env example

**🤖 Claude:**

Now the agent graph: safety check, escalation, tower broadcast and the emergency reply.

- ran: Check send_message and escalate tool schemas
- ran: Add safety broadcast node, emergency replies and wiring
- ran: Fix imports and type-check

**🤖 Claude:**

Type-check passes. Notice board: building hazards show at the top for the whole tower, even if reported from one flat. Personal-safety reports never appear there:

- ran: Update notice board query and join rules

**🤖 Claude:**

Operator precedence is wrong there. Fixing it explicitly:

- ran: Fix join condition precedence, type-check, format

**🤖 Claude:**

Now tests. Here's the existing safety test:

- ran: Read safety tests and SLA specs
- ran: Read safety test table and SLA spec
- ran: Add unit and e2e tests for critical handling, run suites

**🤖 Claude:**

All tests pass: 102 unit and 17 e2e. Next, a check that the new rules don't raise false alarms on the 100-message evaluation set:

- ran: Run rules-only eval and restore saved report

**🤖 Claude:**

No change: safety recall is still 100%, with 0 false alarms. Now the screens:

- ran: Read priority badge, app header, manager board
- ran: cd apps/web/src; sed -n 14,34p App.tsx
- ran: Add priority labels, help desk buttons, call buttons and critical styling
- ran: Add priority rules legend to manager board
- ran: Fix import, type-check and lint web

**🤖 Claude:**

Moving those constants into a separate file to satisfy the lint rule:

- ran: Move priority constants to lib/priority.ts and re-check

**🤖 Claude:**

Clean. The live database still has the old 60-minute Critical deadline, so I'll reseed it (it's empty since the last reset). Then a live test with the real AI model:

- ran: Reseed, then send gas, abuse report and insult live
- ran: Find remaining raw priority codes in messages
- ran: Search for priority interpolation in messages
- ran: Use priority labels in escalations; tidy critical reply
- ran: Fix import, then type-check, lint and run tests

**🤖 Claude:**

All checks pass. Next I'll trigger a Tower B hazard and screenshot what a neighbour sees:

- ran: Trigger a lift entrapment in Tower B and screenshot
- read: scratchpad/alert.png

**🤖 Claude:**

That's what a neighbour sees. Now resetting the demo data, adding the priority rules to the README, and committing:

- ran: Reset data, update README, stage and scan for secrets
- ran: Show env example diff, commit and push

**🤖 Claude:**

Tickets now have four priorities, and anything that risks someone's life is always **Critical**. Critical reports also get tap-to-call help desk and 112 buttons, and building hazards alert the whole tower. It's pushed to main and the demo data is reset. Reload the browser to see it.

**Priority rules**

| Priority | When | Fix within |
|---|---|---|
| **Critical** | Risk to life or body: someone stuck in a lift, gas leak, fire or smoke, sparking or live wire, collapse, **abuse, violence, threats or harassment**, medical emergency (unconscious, not breathing, heavy bleeding) | 30 min; manager alerted at once |
| **High** | Essential service down for many: no water, lift not working, tower power cut | 4 h |
| **Medium** | One flat affected: leak, blocked drain, flat electrical fault | 24 h |
| **Low** | Cleaning, pests, parking, garden | 3 days |

- Every screen shows these labels instead of P1–P4. The manager board has a "Priority rules" panel that explains them.
- Abuse reports are recognised in English, Hinglish and Hindi ("maar raha hai", "पीट रहा है"). A message that only insults the staff ("you people are useless idiots") still gets no ticket.
- If the AI wrongly treats a violence report as an insult, it still becomes Critical. There's a test for exactly that case.

**Help desk number**
- The top bar on every screen has **📞 Help desk** and **🚑 112** buttons. Tapping one opens the phone dialer.
- Every Critical reply in the chat has red call buttons.
- The help desk number is a placeholder, +91 11 4000 1100. To change it, set `HELPDESK_PHONE` in `apps/api/.env` (it's now listed in `.env.example`).

**Tower broadcast**
- Gas, fire, someone stuck in a lift, a live wire or a collapse sends a red alert to every resident of that tower. The alert has safety advice (e.g. "don't use switches or flames", "use the stairs") and call buttons.
- The ticket is pinned at the top of the tower's notice board with a 🚨 CRITICAL tag, so neighbours can press "Me too" or call.

**One decision for you:** I did **not** broadcast abuse, violence or medical reports to the tower. Telling the whole tower "abuse reported in flat A-1203" could put the victim at more risk. It also exposes the person who reported it. Those reports go straight to the manager, the committee and security. The reporter is told their report is private. If you want them broadcast anyway, it's a one-line change.

**Checks**
- 102 unit and 17 end-to-end tests pass. Lint and the web type check are clean.
- On the 100-message evaluation set, safety detection still catches every emergency, with no false alarms.
- With the real AI model:
  - **Gas report in Tower C:** Critical; the reporter got call buttons, the rest of Tower C got the alert, and Tower A got nothing.
  - **Report of a man beating his wife:** Critical; the committee was alerted and nothing was broadcast.
  - **Insult:** no ticket.

I also updated the README.
