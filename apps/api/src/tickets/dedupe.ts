import {
  TOWER_WIDE_CATEGORIES,
  type Category,
  type Scope,
} from '../common/domain.js';
import type { IntakeParse } from '../llm/schemas.js';

// Pure dedupe logic (no I/O) so it can be unit tested and reused by the eval.

export interface ResidentHome {
  flatId: string; // "B-1203"
  towerId: string; // "B"
  floor: number;
}

export interface ResolvedLocation {
  towerId: string | null;
  floor: number | null;
  flatId: string | null;
  commonArea: string | null;
  scope: Scope;
  /** Dedupe bucket: only tickets with the same key can merge. */
  locationKey: string;
  assetId: string | null;
}

/**
 * Turn a parse + the reporter's home into a concrete location.
 * The resident's flat fills in what the message leaves out; tower-wide
 * categories (lift, water supply) are always bucketed per tower so 30 flats
 * reporting "no water" land in one bucket, while a different tower never does.
 */
export function resolveLocation(
  p: Pick<
    IntakeParse,
    | 'category'
    | 'tower'
    | 'floor'
    | 'flatNumber'
    | 'commonArea'
    | 'scope'
    | 'assetHint'
  >,
  home: ResidentHome | null,
): ResolvedLocation {
  const category = p.category as Category;
  let scope: Scope = p.scope;
  if (category === 'LIFT' || category === 'WATER_SUPPLY') scope = 'TOWER';
  else if (TOWER_WIDE_CATEGORIES.has(category) && scope === 'FLOOR')
    scope = 'TOWER';
  if (scope === 'COMMON' && !p.commonArea && p.tower) scope = 'TOWER';

  const towerId =
    scope === 'COMMON' ? (p.tower ?? null) : (p.tower ?? home?.towerId ?? null);
  const sameTowerAsHome = towerId !== null && towerId === home?.towerId;
  const flatId =
    p.flatNumber && towerId
      ? `${towerId}-${p.flatNumber}`
      : sameTowerAsHome
        ? home!.flatId
        : null;
  const floor =
    p.floor ??
    (p.flatNumber
      ? Math.floor(Number(p.flatNumber) / 100) || null
      : sameTowerAsHome
        ? home!.floor
        : null);

  let locationKey: string;
  if (scope === 'COMMON') locationKey = `C:${p.commonArea ?? 'GENERAL'}`;
  else if (!towerId) locationKey = `C:${p.commonArea ?? 'GENERAL'}`;
  else if (scope === 'TOWER') locationKey = `T:${towerId}`;
  else if (scope === 'FLOOR') locationKey = `T:${towerId}:F${floor ?? '?'}`;
  else locationKey = `F:${flatId ?? `${towerId}-?`}`;

  return {
    towerId,
    floor,
    flatId: scope === 'FLAT' ? flatId : null,
    commonArea: scope === 'COMMON' ? (p.commonArea ?? null) : null,
    scope: !towerId && scope !== 'COMMON' ? 'COMMON' : scope,
    locationKey,
    assetId: resolveAsset(category, towerId, p.assetHint, p.commonArea),
  };
}

export function resolveAsset(
  category: Category,
  towerId: string | null,
  hint: string | null,
  commonArea: string | null,
): string | null {
  const h = (hint ?? '').toLowerCase();
  if (category === 'LIFT' && towerId) {
    const n =
      h.match(/\b([12])\b/)?.[1] ??
      (/(first|left|pehl)/.test(h)
        ? '1'
        : /(second|right|doosr|dusr)/.test(h)
          ? '2'
          : null);
    return n ? `LIFT-${towerId}${n}` : null;
  }
  if (category === 'WATER_SUPPLY' && towerId && /pump|motor/.test(h))
    return `PUMP-${towerId}`;
  if (category === 'ELECTRICAL' && /\b(dg|generator)\b/.test(h)) return 'DG-1';
  if (
    /barrier|gate/.test(h) ||
    (category === 'SECURITY' && commonArea === 'MAIN_GATE' && /barrier/.test(h))
  )
    return commonArea === 'REAR_GATE' ? 'GATE-REAR' : 'GATE-MAIN';
  return null;
}

export interface DedupeCandidate {
  ticketId: string;
  category: string;
  locationKey: string;
  assetId: string | null;
  status: string;
  lastReportedAt: Date;
  safetyRisk?: boolean;
  /** Max cosine similarity between the new issue embedding and the ticket's reports. */
  similarity: number;
}

export interface DedupeInput {
  category: string;
  locationKey: string;
  assetId: string | null;
  now: Date;
  /** An emergency never merges into a non-emergency ticket. */
  safetyRisk?: boolean;
}

export interface DedupeConfig {
  threshold: number;
  windowHours: number;
}

export type DedupeDecision =
  | { duplicate: true; ticketId: string; similarity: number; reason: string }
  | { duplicate: false; reason: string; bestSimilarity: number | null };

/**
 * Categories that residents (and the parser) use interchangeably for the same
 * problem. "Paani nahi aa raha" can come back as WATER_SUPPLY or PLUMBING; in
 * the same location bucket they are compared with each other. Similarity is
 * still required, so a drain leak never merges into "no water".
 */
const RELATED_CATEGORIES: Record<string, readonly string[]> = {
  WATER_SUPPLY: ['WATER_SUPPLY', 'PLUMBING'],
  PLUMBING: ['PLUMBING', 'WATER_SUPPLY'],
};

export function relatedCategories(category: string): string[] {
  return [...(RELATED_CATEGORIES[category] ?? [category])];
}

/**
 * A new report duplicates an existing ticket only if ALL hold:
 *  - same (or related) category and same location bucket (hard filters:
 *    "similar text, different tower" can never merge),
 *  - the ticket is still open (any age), or was RESOLVED within the time
 *    window (so "still no water" after a fix reopens it),
 *  - the specific assets don't conflict (Lift B1 vs Lift B2),
 *  - an emergency report only merges into an emergency ticket ("child stuck
 *    in lift 1" must not disappear into an open "lift 1 is noisy" ticket),
 *  - cosine similarity of the issue phrases >= threshold.
 */
export function decideDuplicate(
  input: DedupeInput,
  candidates: DedupeCandidate[],
  cfg: DedupeConfig,
): DedupeDecision {
  const windowStart = input.now.getTime() - cfg.windowHours * 3_600_000;
  const categories = relatedCategories(input.category);
  const eligible = candidates.filter(
    (c) =>
      categories.includes(c.category) &&
      c.locationKey === input.locationKey &&
      (c.status !== 'RESOLVED' || c.lastReportedAt.getTime() >= windowStart) &&
      !(c.assetId && input.assetId && c.assetId !== input.assetId) &&
      !(input.safetyRisk && !c.safetyRisk),
  );
  if (eligible.length === 0)
    return {
      duplicate: false,
      reason: 'no open ticket in same category + location',
      bestSimilarity: null,
    };
  const best = eligible.reduce((a, b) => (b.similarity > a.similarity ? b : a));
  if (best.similarity >= cfg.threshold)
    return {
      duplicate: true,
      ticketId: best.ticketId,
      similarity: best.similarity,
      reason: `same ${input.category} @ ${input.locationKey}, similarity ${best.similarity.toFixed(3)} >= ${cfg.threshold}`,
    };
  return {
    duplicate: false,
    reason: `best similarity ${best.similarity.toFixed(3)} < ${cfg.threshold}`,
    bestSimilarity: best.similarity,
  };
}
