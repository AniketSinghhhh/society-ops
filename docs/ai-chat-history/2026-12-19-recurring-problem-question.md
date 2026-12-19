# Recurring problem question

Claude Code session `979c1603` · 2026-12-19 12:37 → 2026-12-19 12:38 UTC

Exported with `scripts/export-chat-history.mjs`. Tool calls are shown as one-line summaries; their output is left out. Secrets are redacted.

---

### 🧑 User · 2026-12-19 12:37 UTC

Okay, what happens if a ticket is created and user basically says that my voter is not coming up? After that, voter basically pani, yeah. So if he says that a voter is not coming up, and then plumber says that is already fixed and they close it up, but again he faces the same issue. So again, when he will create a new ticket, should it shouldn't be it verify first, and after that let it know how the architecture right now it is working? Because if it does not work still, and if it is closed, then it will create a new ticket up if it's still not working.

**🤖 Claude:**

Let me check exactly how the code handles that case before answering.

- ran: Inspect how resolved/closed tickets affect dedupe and reopen
- ran: Read dedupe candidate time window conditions

**🤖 Claude:**

Short answer: the system already checks with the resident before closing. A new complaint after the ticket is fully closed becomes a brand-new ticket with no link to the old one. Reading the code to confirm that, I also found a related gap worth fixing.

**How it works today**

When the plumber says "fixed", the ticket is marked **Resolved, not Closed**. Every resident who reported it gets a message: "Is it fixed? YES / NO". Then:

| What happens next | Result |
|---|---|
| Resident replies **"No, still not working"** | Ticket **reopens**, vendor alerted, new SLA deadline |
| Resident sends a fresh complaint ("paani nahi aa raha") while it's still Resolved | Duplicate check finds the Resolved ticket, **merges and reopens** it |
| Resident replies **YES**, or nobody replies for 48 hours | Ticket **Closed** |
| Water fails again **after** it's Closed | **New ticket**, with no link to the old one |

So the plumber can't close a ticket alone: it only closes after a resident says yes or stays silent for 48 hours. The gap is the last row.

**Gaps**

1. **A repeat after closing isn't recognised.** If the water stops two days after the fix, the manager sees a normal new ticket. Nothing says "this was fixed on Tuesday and failed again", and the plumber's failed fix isn't counted against them. The weekly insights only catch it later, if the same asset fails 3+ times in 30 days.
2. **The duplicate check looks back only 24 hours from the last report.** This applies to open tickets too:
   - **Long outage:** if water is out for two days and nobody reports it for 24 hours, the next report creates a second ticket for the same outage.
   - **Waiting for the resident's YES:** if a fresh "paani nahi aa raha" arrives more than 24 hours after the last report, it creates a new ticket instead of reopening.

**Recommendation**

- **Open tickets have no time limit.** An open or Resolved ticket matches for as long as it's open, so a new report always merges into or reopens it.
- **Recently closed tickets: a linked "repeat" ticket, not a reopen.** If a new complaint matches a ticket closed in the last 7 days (same category, location and similarity check), create a new ticket marked **"Repeat of #1042, fixed on Tuesday"**, and:
  - raise its priority one level;
  - alert the manager straight away;
  - send it to the same vendor;
  - count it as a failed fix in the vendor's weekly performance.

  I'd make a new linked ticket rather than reopening the old one. The old ticket's record stays accurate, and the repeat is visible on its own.
- **No extra question to the resident.** Asking "is this the same issue as #1042?" adds friction; the system can link it automatically.

This means a small schema change (a "repeat of" link on the ticket), changes to the duplicate check and agent graph, a badge in the manager view, and new tests.

Should I build this, the open-ticket fix plus the linked repeat tickets with a 7-day window?
