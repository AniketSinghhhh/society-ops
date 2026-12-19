# Critical eval scenarios

Claude Code session `979c1603` · 2026-12-19 13:23 → 2026-12-19 13:26 UTC

Exported with `scripts/export-chat-history.mjs`. Tool calls are shown as one-line summaries; their output is left out. Secrets are redacted.

---

### 🧑 User · 2026-12-19 13:23 UTC

make sure to run evals All right. Just add the evals into the evals as well. Just add a few of the things new related to the critical scenarios. For example, child is stuck into the lift, or gas leakage or something like that, right? And do not add any assaulted part, that she is getting assaulted or something like that. Let's just for now keep it simple, and make sure to run each eval first and then do let me know after that. Basically make it as a final push basically. And I'll just provide you the things that we require, so after that you can create those as well.

- ran: Inspect eval dataset structure and current report
- ran: Read safety rows and find hardcoded dataset size

**🤖 Claude:**

I'll add 10 critical scenarios: children stuck in lifts (two reports of the same incident, to also test dedupe), gas leaks, fire/smoke, sparking and a collapsed railing. Nothing about assault.

- ran: Add 10 critical scenarios to the eval dataset

**🤖 Claude:**

Dataset is ready (110 rows). First run: rules-only (no AI calls):

- ran: Run rules-only eval on 110 messages
- ran: Show report sections and error lists
- ran: cd apps/api; sed -n 225,300p eval/run-eval.ts
- ran: Read sim loop start and SimTicket type
- ran: Block emergency→non-emergency merges in agent, service and eval; add test

**🤖 Claude:**

Unit tests pass (103). Rerunning the rules-only eval:

- ran: Rerun rules-only eval and show false merges

**🤖 Claude:**

Precision is back to 91.9%. Only the two older false merges remain, and the new emergencies are all separate. Next, the full evaluation with the real AI model (Groq):

- ran: Run the full LLM evaluation

**🤖 Claude:**

The full run finished. Groq's rate limit kicked in a few times, and the retries handled it. Checking the one category miss and whether any message fell back to the backup parser:

- ran: Show LLM pipeline error details
- ran: Read README evaluation section
- ran: Update eval numbers and dataset size in docs

**🤖 Claude:**

Final checks before the push: lint, unit, e2e, web type check, then a secret scan:

- ran: Run all checks, stage, and scan for secrets
- ran: Commit and push the final changes

**🤖 Claude:**

I added 10 critical scenarios to the evaluation set and ran both evaluations. Adding them exposed a real bug, which I fixed before re-running. All checks pass and the final version is pushed to main.

**New scenarios** (110 messages now, nothing about assault):
- **Children stuck in lifts:** two reports of the same Tower B incident, to also test merging, plus one in Hindi.
- **Gas leaks:** a cylinder leak, and gas smell in a corridor.
- **Fire and smoke:** smoke from an electrical panel, a kitchen fire, smoke filling a floor.
- **Other hazards:** sparking at a geyser switch, and a collapsed balcony railing.

**Bug found and fixed:** "kid stuck in lift 1" was merged into an existing "lift 1 is making noise" ticket. The trapped child would have been handled as an ordinary ticket instead of Critical. An emergency report now only merges into another emergency ticket. I applied the fix to the app and to the evaluation, and added a test.

**Results**

| Run | Category accuracy | Safety cases caught | False alarms | Duplicate detection (precision / recall) |
|---|---|---|---|---|
| Full, with the AI model | 98.9% | 20 of 20 | 0 | 94.0% / 86.8% |
| Rules only (no AI) | 94.7% | 20 of 20 | 0 | 91.9% / 86.8% |

- The only wrong category was "smoke from the electrical panel": the AI filed it as electrical instead of fire. It was still flagged Critical.
- Groq's rate limit was hit during the run, so 20 messages were handled by the backup model. That's the fallback working as designed.
- Unit tests (103), end-to-end tests (17), lint and the web type check all pass.

I updated the README, `CLAUDE.md` and `AI_USAGE.md` with the new numbers. Nothing secret was committed.

Send me the list of what you need next and I'll build it.
