# SocietyOps evaluation report

Generated 2026-12-17T10:22:22.198Z · 100 labelled synthetic messages (English / Hinglish / Devanagari) · embeddings: local `Xenova/multilingual-e5-small`

LLM: provider `groq`, primary `openai/gpt-oss-120b`, fallback `qwen/qwen3.8-27b`. The "LLM pipeline" row is the production chain (rules for obvious spam → LLM → fallback model → rules), plus the deterministic safety rules.

## Summary

| Parser | Category accuracy | Message-type accuracy | Non-actionable wrongly routed | Vague → clarified/held | Clear complaints wrongly held | Safety recall | Safety false alarms | Dedupe precision | Dedupe recall | Dedupe F1 |
|---|---|---|---|---|---|---|---|---|---|---|
| LLM pipeline | 98.8% | 99.0% | 0/13 | 3/3 | 0/84 | **100.0%** | 0 | 100.0% | 90.0% | 94.7% |
| Rule-based fallback | 94.0% | 99.0% | 0/13 | 3/3 | 0/84 | **100.0%** | 0 | 91.8% | 86.7% | 89.1% |

Definitions: *category accuracy* over clear complaints; *message type* = complaint / spam / abusive / irrelevant; dedupe metrics are pairwise over all labelled complaint pairs (same incident ⇔ same ticket), simulated sequentially exactly as the agent does (fast path, then category + location bucket + asset + cosine on the issue phrase).

## Dedupe threshold sweep

Hard filters (category, location bucket, asset, time window) do most of the work; the cosine threshold on the location-free issue phrase only separates different problems inside the same bucket.

### LLM pipeline

| Threshold | Precision | Recall | F1 | Tickets (true incidents: 50) |
|---|---|---|---|---|
| 0.80 | 89.0% | 90.0% | 89.5% | 50 |
| 0.82 | 89.0% | 90.0% | 89.5% | 50 |
| 0.84 | 89.0% | 90.0% | 89.5% | 50 |
| 0.86 | 93.1% | 90.0% | 91.5% | 51 |
| 0.88 (current) | 100.0% | 90.0% | 94.7% | 52 |
| 0.90 | 100.0% | 78.9% | 88.2% | 56 |
| 0.92 | 100.0% | 75.6% | 86.1% | 58 |
| 0.94 | 100.0% | 74.4% | 85.4% | 59 |
| 0.96 | 100.0% | 62.2% | 76.7% | 62 |

### Rule-based fallback

| Threshold | Precision | Recall | F1 | Tickets (true incidents: 50) |
|---|---|---|---|---|
| 0.80 | 89.7% | 86.7% | 88.1% | 50 |
| 0.82 | 89.7% | 86.7% | 88.1% | 50 |
| 0.84 | 89.7% | 86.7% | 88.1% | 50 |
| 0.86 | 91.8% | 86.7% | 89.1% | 51 |
| 0.88 (current) | 91.8% | 86.7% | 89.1% | 51 |
| 0.90 | 91.8% | 86.7% | 89.1% | 51 |
| 0.92 | 91.8% | 86.7% | 89.1% | 51 |
| 0.94 | 91.7% | 85.6% | 88.5% | 52 |
| 0.96 | 91.7% | 85.6% | 88.5% | 52 |

## Details

### LLM pipeline

Parsed by: `llm:openai/gpt-oss-120b` ×60, `rules (llm failed)` ×16, `llm:qwen/qwen3.8-27b` ×20, `rules:spam` ×4

Dedupe at threshold 0.88: 52 tickets for 50 true incidents · pairs TP 81 / FP 0 / FN 9

**Miscategorised**

- #71 "staircase not cleaned for a week" — expected HOUSEKEEPING, got OTHER

**Wrong message type**

- #71 "staircase not cleaned for a week" — expected complaint, got irrelevant

**Missed merges** (one example per incident)

- G-PE: "power cut in tower E, DG also not started" ⟷ "light gayi hai, inverter bhi khatam"
- G-GD: "garbage not collected in tower D for 2 days" ⟷ "D block garbage room is overflowing and stinking"

### Rule-based fallback

Parsed by: `rules` ×100

Dedupe at threshold 0.88: 51 tickets for 50 true incidents · pairs TP 78 / FP 7 / FN 12

**Miscategorised**

- #29 "No electricity in E block since 30 mins" — expected ELECTRICAL, got PLUMBING
- #37 "D block garbage room is overflowing and stinking" — expected HOUSEKEEPING, got PLUMBING
- #64 "visitor car blocking my car in basement" — expected PARKING, got PLUMBING
- #71 "staircase not cleaned for a week" — expected HOUSEKEEPING, got OTHER
- #73 "C tower ke lift lobby mein paan ke daag, safai nahi hui" — expected HOUSEKEEPING, got LIFT

**Wrong message type**

- #71 "staircase not cleaned for a week" — expected complaint, got irrelevant

**False merges** (one example per group pair)

- "main gate barrier kharab hai, guard manually khol raha hai" (G-GATE) ⟷ "main gate ke camera band hai kya? screen blank hai" (G-CCTV)
- "someone parked in my parking slot again" (K-1) ⟷ "meri parking mein kisi ne gaadi laga di" (K-2)

**Missed merges** (one example per incident)

- G-PE: "power cut in tower E, DG also not started" ⟷ "No electricity in E block since 30 mins"
- G-GD: "garbage not collected in tower D for 2 days" ⟷ "D block garbage room is overflowing and stinking"

