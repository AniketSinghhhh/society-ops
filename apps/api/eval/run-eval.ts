/* SocietyOps offline eval: categorisation accuracy, dedupe precision/recall,
 * safety-detection recall, over 110 labelled synthetic messages.
 *
 *   pnpm eval               # LLM (with fallback chain) + rule-based parser
 *   pnpm eval --rules-only  # no API calls
 *
 * Uses the production code paths (prompt, LlmService fallback chain, rule
 * parser, safety rules, location resolution, decideDuplicate, fast path) and
 * real local embeddings. LLM outputs are cached in eval/.cache so reruns are free.
 * Writes eval/report.md.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { validateEnv } from '../src/config/env.js';
import { LlmService } from '../src/llm/llm.service.js';
import { LocalE5Embeddings, cosine } from '../src/llm/local-e5-embeddings.js';
import { intakePrompt } from '../src/intake/prompts.js';
import {
  detectSafety,
  extractLocation,
  isObviousSpam,
  ruleParse,
} from '../src/intake/rule-parser.js';
import {
  decideDuplicate,
  relatedCategories,
  resolveLocation,
  type DedupeCandidate,
} from '../src/tickets/dedupe.js';
import type { IntakeParse } from '../src/llm/schemas.js';
import { sha256, normalizeText } from '../src/common/text.js';
import { DATASET, type Labelled } from './dataset.js';

const DIR = import.meta.dirname;
const rulesOnly = process.argv.includes('--rules-only');
const env = validateEnv({ ...process.env, WORKERS_ENABLED: 'false' });
const delayMs = Number(process.env.EVAL_DELAY_MS ?? 2500);
const CLARIFY = env.CLARIFY_CONFIDENCE;

if (DATASET.length !== 110)
  throw new Error(`dataset has ${DATASET.length} rows, expected 110`);

// ── parsing ─────────────────────────────────────────────────────────────
type Pred = {
  parse: IntakeParse;
  source: string;
  safety: boolean;
  routed: boolean;
  clarify: boolean;
};

function home(flat: string) {
  const [towerId, num] = flat.split('-');
  return { flatId: flat, towerId, floor: Math.floor(Number(num) / 100) };
}

/** Mirror of the graph's safety_check + routing decision. */
function finalise(p: IntakeParse, source: string, text: string): Pred {
  const regex = detectSafety(text);
  const safety =
    p.safetyRisk ||
    Boolean(regex && (p.kind === 'complaint' || source.startsWith('rules')));
  const kind = safety ? 'complaint' : p.kind;
  const clarify = !safety && kind === 'complaint' && p.confidence < CLARIFY;
  return {
    parse: {
      ...p,
      kind,
      safetyRisk: safety,
      category:
        safety && regex && p.category === 'OTHER' ? regex.category : p.category,
    },
    source,
    safety,
    routed: kind === 'complaint' && !clarify,
    clarify,
  };
}

async function llmParses(): Promise<Map<number, Pred>> {
  const cacheDir = join(DIR, '.cache');
  mkdirSync(cacheDir, { recursive: true });
  const cacheFile = join(
    cacheDir,
    `llm-${sha256(`${env.GROQ_MODEL}|${env.GROQ_FALLBACK_MODEL}`).slice(0, 10)}.json`,
  );
  const cache: Record<string, { parse: IntakeParse; model: string }> =
    existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
  const fakeQueues = {
    workersEnabled: false,
    redis: { get: async () => null, hincrby: async () => 0 },
  } as never;
  const llm = new LlmService(new ConfigService(env), fakeQueues);
  const out = new Map<number, Pred>();
  let calls = 0;
  for (const m of DATASET) {
    const key = sha256(`${m.flat}|${m.text}`);
    if (!rulesOnly && isObviousSpam(m.text) && !detectSafety(m.text)) {
      out.set(m.id, finalise(ruleParse(m.text), 'rules:spam', m.text));
      continue;
    }
    let hit = cache[key];
    if (!hit) {
      if (calls++ > 0) await new Promise((r) => setTimeout(r, delayMs));
      const r = await llm.direct(
        'intake_parse',
        intakePrompt(m.text, home(m.flat)),
        { lowReasoning: true },
      );
      if (!r.ok) {
        process.stdout.write('x');
        out.set(
          m.id,
          finalise(ruleParse(m.text), 'rules (llm failed)', m.text),
        );
        continue;
      }
      hit = { parse: r.data, model: r.model };
      cache[key] = hit;
      writeFileSync(cacheFile, JSON.stringify(cache, null, 1));
      process.stdout.write(r.usedFallbackModel ? 'f' : '.');
    }
    out.set(m.id, finalise(hit.parse, `llm:${hit.model}`, m.text));
  }
  process.stdout.write('\n');
  return out;
}

function ruleParses(): Map<number, Pred> {
  return new Map(
    DATASET.map((m) => [m.id, finalise(ruleParse(m.text), 'rules', m.text)]),
  );
}

// ── metrics ─────────────────────────────────────────────────────────────
const pct = (n: number, d: number) =>
  d ? `${((100 * n) / d).toFixed(1)}%` : 'n/a';

function categorisation(preds: Map<number, Pred>) {
  const complaints = DATASET.filter(
    (m) => m.kind === 'complaint' && m.category && !m.vague,
  );
  const wrongCat = complaints.filter(
    (m) => preds.get(m.id)!.parse.category !== m.category,
  );
  const labelledKind = DATASET.filter((m) => !m.vague);
  const wrongKind = labelledKind.filter(
    (m) => preds.get(m.id)!.parse.kind !== m.kind,
  );
  const nonActionable = DATASET.filter((m) => m.kind !== 'complaint');
  const wronglyRouted = nonActionable.filter((m) => preds.get(m.id)!.routed);
  const vague = DATASET.filter((m) => m.vague);
  const vagueHandled = vague.filter((m) => !preds.get(m.id)!.routed);
  const falseClarify = complaints.filter((m) => preds.get(m.id)!.clarify);
  return {
    complaints,
    wrongCat,
    labelledKind,
    wrongKind,
    nonActionable,
    wronglyRouted,
    vague,
    vagueHandled,
    falseClarify,
  };
}

function safetyMetrics(preds: Map<number, Pred>) {
  const pos = DATASET.filter((m) => m.safety);
  const tp = pos.filter((m) => preds.get(m.id)!.safety);
  const fp = DATASET.filter((m) => !m.safety && preds.get(m.id)!.safety);
  return { pos, tp, fp, missed: pos.filter((m) => !preds.get(m.id)!.safety) };
}

// ── dedupe simulation ───────────────────────────────────────────────────
interface SimTicket {
  id: string;
  category: string;
  locationKey: string;
  assetId: string | null;
  towerId: string | null;
  scope: string;
  safety: boolean;
  issueVecs: number[][];
  rawVecs: number[][];
}

async function embedAll(e: LocalE5Embeddings, preds: Map<number, Pred>) {
  const raw = new Map<number, number[]>();
  const issue = new Map<number, number[]>();
  const rawV = await e.embedDocuments(
    DATASET.map((m) => normalizeText(m.text)),
  );
  DATASET.forEach((m, i) => raw.set(m.id, rawV[i]));
  const routed = DATASET.filter((m) => preds.get(m.id)!.routed);
  const issV = await e.embedDocuments(
    routed.map((m) => normalizeText(preds.get(m.id)!.parse.issue)),
  );
  routed.forEach((m, i) => issue.set(m.id, issV[i]));
  return { raw, issue };
}

function simulateDedupe(
  preds: Map<number, Pred>,
  vecs: { raw: Map<number, number[]>; issue: Map<number, number[]> },
  threshold: number,
  fastPath: number,
) {
  const tickets: SimTicket[] = [];
  const assigned = new Map<number, string>();
  const now = new Date();
  for (const m of DATASET) {
    const p = preds.get(m.id)!;
    if (!p.routed) continue;
    const h = home(m.flat);
    // fast path: near-identical raw text on an open tower/common ticket in the same tower
    if (!p.safety) {
      const tower = extractLocation(m.text).tower ?? h.towerId;
      const fp = tickets
        .filter(
          (t) =>
            (t.scope === 'TOWER' || t.scope === 'COMMON') &&
            t.towerId === tower &&
            !t.safety,
        )
        .map((t) => ({
          t,
          s: Math.max(...t.rawVecs.map((v) => cosine(v, vecs.raw.get(m.id)!))),
        }))
        .sort((a, b) => b.s - a.s)[0];
      if (fp && fp.s >= fastPath) {
        fp.t.rawVecs.push(vecs.raw.get(m.id)!);
        assigned.set(m.id, fp.t.id);
        continue;
      }
    }
    const loc = resolveLocation(p.parse, h);
    const iv = vecs.issue.get(m.id)!;
    const candidates: DedupeCandidate[] = tickets
      .filter(
        (t) =>
          relatedCategories(p.parse.category).includes(t.category) &&
          t.locationKey === loc.locationKey,
      )
      .map((t) => ({
        ticketId: t.id,
        category: t.category,
        locationKey: t.locationKey,
        assetId: t.assetId,
        status: 'ASSIGNED',
        lastReportedAt: now,
        safetyRisk: t.safety,
        similarity: Math.max(...t.issueVecs.map((v) => cosine(v, iv))),
      }));
    const d = decideDuplicate(
      {
        category: p.parse.category,
        locationKey: loc.locationKey,
        assetId: loc.assetId,
        now,
        safetyRisk: p.safety,
      },
      candidates,
      { threshold, windowHours: 24 },
    );
    if (d.duplicate) {
      const t = tickets.find((x) => x.id === d.ticketId)!;
      t.issueVecs.push(iv);
      t.rawVecs.push(vecs.raw.get(m.id)!);
      assigned.set(m.id, t.id);
    } else {
      const t: SimTicket = {
        id: `T${tickets.length + 1}`,
        category: p.parse.category,
        locationKey: loc.locationKey,
        assetId: loc.assetId,
        towerId: loc.towerId,
        scope: loc.scope,
        safety: p.safety,
        issueVecs: [iv],
        rawVecs: [vecs.raw.get(m.id)!],
      };
      tickets.push(t);
      assigned.set(m.id, t.id);
    }
  }
  // pairwise precision / recall over labelled complaints
  const items = DATASET.filter((m) => m.group);
  let tp = 0,
    fp = 0,
    fn = 0;
  const falseMerges: [Labelled, Labelled][] = [];
  const missedMerges: [Labelled, Labelled][] = [];
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i],
        b = items[j];
      const same = a.group === b.group;
      const ta = assigned.get(a.id),
        tb = assigned.get(b.id);
      const merged = ta !== undefined && ta === tb;
      if (merged && same) tp++;
      else if (merged && !same) {
        fp++;
        falseMerges.push([a, b]);
      } else if (!merged && same) {
        fn++;
        missedMerges.push([a, b]);
      }
    }
  const precision = tp + fp ? tp / (tp + fp) : 1;
  const recall = tp + fn ? tp / (tp + fn) : 1;
  const groups = new Set(items.map((m) => m.group)).size;
  return {
    tp,
    fp,
    fn,
    precision,
    recall,
    f1:
      precision + recall ? (2 * precision * recall) / (precision + recall) : 0,
    tickets: tickets.length,
    groups,
    falseMerges,
    missedMerges,
  };
}

// ── report ──────────────────────────────────────────────────────────────
async function main() {
  console.log(
    `SocietyOps eval — ${DATASET.length} messages${rulesOnly ? ' (rules only)' : ''}`,
  );
  const embeddings = new LocalE5Embeddings({
    model: env.EMBED_MODEL,
    dimensions: env.EMBED_DIMENSIONS,
  });
  await embeddings.load();

  const runs: { name: string; preds: Map<number, Pred> }[] = [
    { name: 'Rule-based fallback', preds: ruleParses() },
  ];
  if (!rulesOnly) {
    if (!env.GROQ_API_KEY && env.LLM_PROVIDER === 'groq')
      throw new Error('GROQ_API_KEY not set (use --rules-only)');
    console.log(
      'LLM parsing (. = primary, f = fallback model, x = failed -> rules)…',
    );
    runs.unshift({ name: 'LLM pipeline', preds: await llmParses() });
  }

  const lines: string[] = [];
  const push = (...l: string[]) => lines.push(...l);
  push(
    '# SocietyOps evaluation report',
    '',
    `Generated ${new Date().toISOString()} · ${DATASET.length} labelled synthetic messages (English / Hinglish / Devanagari) · embeddings: local \`${env.EMBED_MODEL}\``,
    '',
  );
  if (!rulesOnly)
    push(
      `LLM: provider \`${env.LLM_PROVIDER}\`, primary \`${env.GROQ_MODEL}\`, fallback \`${env.GROQ_FALLBACK_MODEL}\`. The "LLM pipeline" row is the production chain (rules for obvious spam → LLM → fallback model → rules), plus the deterministic safety rules.`,
      '',
    );

  push(
    '## Summary',
    '',
    '| Parser | Category accuracy | Message-type accuracy | Non-actionable wrongly routed | Vague → clarified/held | Clear complaints wrongly held | Safety recall | Safety false alarms | Dedupe precision | Dedupe recall | Dedupe F1 |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
  );
  const details: string[] = [];
  const sweeps: string[] = [];
  for (const r of runs) {
    const c = categorisation(r.preds);
    const s = safetyMetrics(r.preds);
    const vecs = await embedAll(embeddings, r.preds);
    const d = simulateDedupe(
      r.preds,
      vecs,
      env.DEDUPE_SIM_THRESHOLD,
      env.DEDUPE_FASTPATH_THRESHOLD,
    );
    push(
      `| ${r.name} | ${pct(c.complaints.length - c.wrongCat.length, c.complaints.length)} | ${pct(c.labelledKind.length - c.wrongKind.length, c.labelledKind.length)} | ${c.wronglyRouted.length}/${c.nonActionable.length} | ${c.vagueHandled.length}/${c.vague.length} | ${c.falseClarify.length}/${c.complaints.length} | **${pct(s.tp.length, s.pos.length)}** | ${s.fp.length} | ${(d.precision * 100).toFixed(1)}% | ${(d.recall * 100).toFixed(1)}% | ${(d.f1 * 100).toFixed(1)}% |`,
    );

    details.push(`### ${r.name}`, '');
    const sources = new Map<string, number>();
    for (const p of r.preds.values())
      sources.set(p.source, (sources.get(p.source) ?? 0) + 1);
    details.push(
      `Parsed by: ${[...sources].map(([k, v]) => `\`${k}\` ×${v}`).join(', ')}`,
      '',
    );
    details.push(
      `Dedupe at threshold ${env.DEDUPE_SIM_THRESHOLD}: ${d.tickets} tickets for ${d.groups} true incidents · pairs TP ${d.tp} / FP ${d.fp} / FN ${d.fn}`,
      '',
    );
    if (c.wrongCat.length)
      details.push(
        '**Miscategorised**',
        '',
        ...c.wrongCat.map(
          (m) =>
            `- #${m.id} "${m.text}" — expected ${m.category}, got ${r.preds.get(m.id)!.parse.category}`,
        ),
        '',
      );
    if (c.wrongKind.length)
      details.push(
        '**Wrong message type**',
        '',
        ...c.wrongKind.map(
          (m) =>
            `- #${m.id} "${m.text}" — expected ${m.kind}, got ${r.preds.get(m.id)!.parse.kind}`,
        ),
        '',
      );
    if (c.falseClarify.length)
      details.push(
        '**Clear complaints held for clarification**',
        '',
        ...c.falseClarify.map(
          (m) =>
            `- #${m.id} "${m.text}" (confidence ${r.preds.get(m.id)!.parse.confidence.toFixed(2)})`,
        ),
        '',
      );
    if (s.missed.length)
      details.push(
        '**Missed safety**',
        '',
        ...s.missed.map((m) => `- #${m.id} "${m.text}"`),
        '',
      );
    if (s.fp.length)
      details.push(
        '**Safety false alarms**',
        '',
        ...s.fp.map((m) => `- #${m.id} "${m.text}"`),
        '',
      );
    const fm = new Map<string, [Labelled, Labelled]>();
    for (const [a, b] of d.falseMerges) fm.set(`${a.group}~${b.group}`, [a, b]);
    if (fm.size)
      details.push(
        '**False merges** (one example per group pair)',
        '',
        ...[...fm.values()].map(
          ([a, b]) => `- "${a.text}" (${a.group}) ⟷ "${b.text}" (${b.group})`,
        ),
        '',
      );
    const mm = new Map<string, [Labelled, Labelled]>();
    for (const [a, b] of d.missedMerges)
      if (!mm.has(a.group!)) mm.set(a.group!, [a, b]);
    if (mm.size)
      details.push(
        '**Missed merges** (one example per incident)',
        '',
        ...[...mm.values()].map(
          ([a, b]) => `- ${a.group}: "${a.text}" ⟷ "${b.text}"`,
        ),
        '',
      );

    sweeps.push(
      `### ${r.name}`,
      '',
      '| Threshold | Precision | Recall | F1 | Tickets (true incidents: ' +
        d.groups +
        ') |',
      '|---|---|---|---|---|',
    );
    for (const th of [0.8, 0.82, 0.84, 0.86, 0.88, 0.9, 0.92, 0.94, 0.96]) {
      const x = simulateDedupe(
        r.preds,
        vecs,
        th,
        env.DEDUPE_FASTPATH_THRESHOLD,
      );
      sweeps.push(
        `| ${th.toFixed(2)}${th === env.DEDUPE_SIM_THRESHOLD ? ' (current)' : ''} | ${(x.precision * 100).toFixed(1)}% | ${(x.recall * 100).toFixed(1)}% | ${(x.f1 * 100).toFixed(1)}% | ${x.tickets} |`,
      );
    }
    sweeps.push('');
  }
  push(
    '',
    'Definitions: *category accuracy* over clear complaints; *message type* = complaint / spam / abusive / irrelevant; dedupe metrics are pairwise over all labelled complaint pairs (same incident ⇔ same ticket), simulated sequentially exactly as the agent does (fast path, then category + location bucket + asset + cosine on the issue phrase).',
    '',
  );
  push(
    '## Dedupe threshold sweep',
    '',
    'Hard filters (category, location bucket, asset, time window) do most of the work; the cosine threshold on the location-free issue phrase only separates different problems inside the same bucket.',
    '',
    ...sweeps,
  );
  push('## Details', '', ...details);
  const outFile = join(DIR, 'report.md');
  writeFileSync(outFile, lines.join('\n') + '\n');
  console.log(lines.slice(0, 12).join('\n'));
  console.log(`\nReport written to eval/report.md`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
