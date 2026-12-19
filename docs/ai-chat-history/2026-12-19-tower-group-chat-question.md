# Tower group chat question

Claude Code session `979c1603` · 2026-12-19 12:59 → 2026-12-19 12:59 UTC

Exported with `scripts/export-chat-history.mjs`. Tool calls are shown as one-line summaries; their output is left out. Secrets are redacted.

---

### 🧑 User · 2026-12-19 12:59 UTC

So just tell me one thing. Right now, if we are storing this like chat history, if this will be in WhatsApp, so at that time we will if we want to create a group, basically, because right now it's just conversation that the society, basically I think like all people do have like their different chats, but that will not gonna make any sense, because if it is like kind of tower wise, so it should be like tower A like chat history, then tower B, tower C, where like every people can see their messages, right? And according to the messages they can create the tickets, because if one reported and other won't be able to see, then other people will start reporting the same.

**🤖 Claude:**

Short answer: keep each resident's chat private, but add a shared **tower notice board**: one read-only feed per tower that shows the open tower-wide problems. Residents then see "No water in Tower B, plumber assigned, ETA 4 pm" before they report it, and can tap "Me too" instead of typing it again.

**How it works today**

Each resident has a private 1-to-1 chat with the helpdesk, and duplicates are already handled behind the scenes. If 5 people in Tower B report "no water", there is still only one ticket: each person gets "already reported, ETA X", and all 5 get every update.

So the system never creates duplicate tickets. The gap you're pointing at is real, though: people can't see that a problem is already reported, so they still take the time to report it.

**Why not one group chat per tower**

- **Noise.** 100+ flats in one group means "no water" ×40, "+1", "any update?", and arguments. Real reports get buried, which is the WhatsApp chaos this product is meant to replace.
- **Privacy.** Many complaints are personal: a leak in my bathroom, a neighbour's parking, security concerns. People won't post those in front of the whole tower.
- **Mixed problems.** Flat-level issues would share a channel with tower-wide ones, and residents would be confused about what applies to them.
- **WhatsApp limits.** As far as I know, the WhatsApp Business API is built for 1-to-1 business chats, and its support for groups is limited. This needs checking against Meta's current docs before we design around it.

**Recommended setup**

| Channel | Who sees it | What's in it |
|---|---|---|
| Private chat (as now) | One resident and the helpdesk | Reporting problems, personal updates, "Is it fixed? YES / NO" |
| Tower notice board (new) | Everyone in that tower, read-only | Open tower-wide issues (water, lift, power) and common-area issues, each with status, ETA and number of reporters; posted by the system, not by residents |

In practice:
1. **Tower-wide tickets go on the board.** When one is created (for example "No water — Tower B"), the system posts it there. Flat-level tickets like "my tap is leaking" never appear, so privacy holds.
2. **"Me too" joins the ticket.** A resident who taps it on a board item is added as a reporter, gets the updates in their private chat, and nothing is retyped.
3. **The board updates itself.** Vendor progress and "Fixed, please confirm" update the board post.
4. **On WhatsApp,** the board could be a broadcast list or a WhatsApp Channel per tower, or a link to a web page, depending on what the API supports.

**What it would take in this app**
- A "Tower B updates" panel in the Resident view, above or beside the chat, with a "Me too" button.
- A small API endpoint that lists open tower and common-area tickets for a tower.
- A "join ticket" action that reuses the existing merge logic.

The data and the merge logic already exist, so this is mostly new UI plus one endpoint. Should I build it?
