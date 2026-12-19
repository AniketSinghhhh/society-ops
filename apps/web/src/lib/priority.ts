/** Stored as P1..P4; people see Critical / High / Medium / Low. */
export const PRIORITY_LABEL: Record<string, string> = { P1: 'Critical', P2: 'High', P3: 'Medium', P4: 'Low' }

/** What each priority means; shown to the manager. */
export const PRIORITY_RULES: { p: string; rule: string; sla: string }[] = [
  { p: 'P1', rule: 'Risk to life or body: person trapped in lift, gas leak, fire/smoke, live wire, collapse, abuse or violence, medical emergency', sla: 'fix in 30 min · manager alerted at once · tower warned (hazards)' },
  { p: 'P2', rule: 'Essential service down for many: no water, lift not working, tower power cut, security gap', sla: 'fix in 4 h' },
  { p: 'P3', rule: "One flat's daily life affected: leak, blocked drain, flat electrical fault, dampness", sla: 'fix in 24 h' },
  { p: 'P4', rule: 'Cosmetic or convenience: cleaning, pests, parking, garden', sla: 'fix in 3 days' },
]
