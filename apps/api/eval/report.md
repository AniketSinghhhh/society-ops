# SocietyOps evaluation report

Generated 2026-12-19T13:25:23.934Z · 110 labelled synthetic messages (English / Hinglish / Devanagari) · embeddings: local `Xenova/multilingual-e5-small`

LLM: provider `groq`, primary `openai/gpt-oss-120b`, fallback `qwen/qwen3.8-27b`. The "LLM pipeline" row is the production chain (rules for obvious spam → LLM → fallback model → rules), plus the deterministic safety rules.

## Summary

| Parser | Category accuracy | Message-type accuracy | Non-actionable wrongly routed | Vague → clarified/held | Clear complaints wrongly held | Safety recall | Safety false alarms | Dedupe precision | Dedupe recall | Dedupe F1 |
|---|---|---|---|---|---|---|---|---|---|---|
| LLM pipeline | 98.9% | 100.0% | 0/13 | 3/3 | 0/94 | **100.0%** | 0 | 94.0% | 86.8% | 90.3% |
| Rule-based fallback | 94.7% | 99.1% | 0/13 | 3/3 | 0/94 | **100.0%** | 0 | 91.9% | 86.8% | 89.3% |

Definitions: *category accuracy* over clear complaints; *message type* = complaint / spam / abusive / irrelevant; dedupe metrics are pairwise over all labelled complaint pairs (same incident ⇔ same ticket), simulated sequentially exactly as the agent does (fast path, then category + location bucket + asset + cosine on the issue phrase).

## Dedupe threshold sweep

Hard filters (category, location bucket, asset, time window) do most of the work; the cosine threshold on the location-free issue phrase only separates different problems inside the same bucket.

### LLM pipeline

| Threshold | Precision | Recall | F1 | Tickets (true incidents: 59) |
|---|---|---|---|---|
| 0.80 | 87.1% | 89.0% | 88.0% | 59 |
| 0.82 | 88.0% | 89.0% | 88.5% | 60 |
| 0.84 | 94.2% | 89.0% | 91.5% | 61 |
| 0.86 | 94.2% | 89.0% | 91.5% | 61 |
| 0.88 (current) | 94.0% | 86.8% | 90.3% | 62 |
| 0.90 | 100.0% | 79.1% | 88.3% | 66 |
| 0.92 | 100.0% | 76.9% | 87.0% | 67 |
| 0.94 | 100.0% | 74.7% | 85.5% | 69 |
| 0.96 | 100.0% | 60.4% | 75.3% | 74 |

### Rule-based fallback

| Threshold | Precision | Recall | F1 | Tickets (true incidents: 59) |
|---|---|---|---|---|
| 0.80 | 89.8% | 86.8% | 88.3% | 59 |
| 0.82 | 89.8% | 86.8% | 88.3% | 59 |
| 0.84 | 89.8% | 86.8% | 88.3% | 59 |
| 0.86 | 91.9% | 86.8% | 89.3% | 60 |
| 0.88 (current) | 91.9% | 86.8% | 89.3% | 60 |
| 0.90 | 91.9% | 86.8% | 89.3% | 60 |
| 0.92 | 91.9% | 86.8% | 89.3% | 60 |
| 0.94 | 91.8% | 85.7% | 88.6% | 61 |
| 0.96 | 91.8% | 85.7% | 88.6% | 61 |

## Details

### LLM pipeline

Parsed by: `llm:openai/gpt-oss-120b` ×86, `llm:qwen/qwen3.8-27b` ×20, `rules:spam` ×4

Dedupe at threshold 0.88: 62 tickets for 59 true incidents · pairs TP 79 / FP 5 / FN 12

**Miscategorised**

- #89 "Tower A ke electrical panel se dhuan nikal raha hai" — expected FIRE_SAFETY, got ELECTRICAL

**False merges** (one example per group pair)

- "बिजली नहीं है पूरे टावर में" (G-PE) ⟷ "corridor lights on 12th floor not working" (E-3)
- "meri parking mein kisi ne gaadi laga di" (K-2) ⟷ "visitor car blocking my car in basement" (K-3)

**Missed merges** (one example per incident)

- G-PE: "power cut in tower C, DG also not started" ⟷ "light gayi hai, inverter bhi khatam"
- G-GATE: "Main gate boom barrier not opening, cars queued outside" ⟷ "main gate barrier kharab hai, guard manually khol raha hai"
- G-GD: "garbage not collected in tower D for 2 days" ⟷ "D block garbage room is overflowing and stinking"
- G-MOSQ: "lots of mosquitoes breeding near the garden fountain" ⟷ "garden mein bahut machhar hai, fogging karwao"

### Rule-based fallback

Parsed by: `rules` ×110

Dedupe at threshold 0.88: 60 tickets for 59 true incidents · pairs TP 79 / FP 7 / FN 12

**Miscategorised**

- #29 "No electricity in C block since 30 mins" — expected ELECTRICAL, got PLUMBING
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

- G-PE: "power cut in tower C, DG also not started" ⟷ "No electricity in C block since 30 mins"
- G-GD: "garbage not collected in tower D for 2 days" ⟷ "D block garbage room is overflowing and stinking"

