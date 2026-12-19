import {
  decideDuplicate,
  resolveLocation,
  resolveAsset,
  type DedupeCandidate,
} from './dedupe.js';
import type { IntakeParse } from '../llm/schemas.js';

const home = { flatId: 'B-1203', towerId: 'B', floor: 12 };
const parse = (o: Partial<IntakeParse>) =>
  ({
    category: 'WATER_SUPPLY',
    tower: null,
    floor: null,
    flatNumber: null,
    commonArea: null,
    scope: 'FLAT',
    assetHint: null,
    ...o,
  }) as IntakeParse;

describe('resolveLocation', () => {
  it('buckets tower-wide categories per tower even if the parser said FLAT', () => {
    const l = resolveLocation(
      parse({ category: 'WATER_SUPPLY', scope: 'FLAT' }),
      home,
    );
    expect(l).toMatchObject({
      scope: 'TOWER',
      towerId: 'B',
      locationKey: 'T:B',
    });
  });

  it('uses the tower named in the message over the resident home', () => {
    expect(
      resolveLocation(parse({ category: 'LIFT', tower: 'C' }), home)
        .locationKey,
    ).toBe('T:C');
  });

  it('keeps flat-level problems per flat', () => {
    expect(
      resolveLocation(parse({ category: 'PLUMBING', scope: 'FLAT' }), home),
    ).toMatchObject({ locationKey: 'F:B-1203', flatId: 'B-1203' });
  });

  it('puts common areas in their own bucket with no tower', () => {
    expect(
      resolveLocation(
        parse({
          category: 'SECURITY',
          scope: 'COMMON',
          commonArea: 'MAIN_GATE',
        }),
        home,
      ),
    ).toMatchObject({ locationKey: 'C:MAIN_GATE', towerId: null });
  });

  it('resolves specific assets', () => {
    expect(resolveAsset('LIFT', 'B', 'lift 2', null)).toBe('LIFT-B2');
    expect(resolveAsset('LIFT', 'B', 'second lift', null)).toBe('LIFT-B2');
    expect(resolveAsset('LIFT', 'B', null, null)).toBeNull();
    expect(resolveAsset('WATER_SUPPLY', 'D', 'pump', null)).toBe('PUMP-D');
    expect(resolveAsset('SECURITY', null, 'boom barrier', 'MAIN_GATE')).toBe(
      'GATE-MAIN',
    );
  });
});

describe('decideDuplicate', () => {
  const now = new Date('2026-12-17T10:00:00Z');
  const cfg = { threshold: 0.88, windowHours: 24 };
  const cand = (o: Partial<DedupeCandidate>): DedupeCandidate => ({
    ticketId: 't1',
    category: 'WATER_SUPPLY',
    locationKey: 'T:B',
    assetId: null,
    status: 'ASSIGNED',
    lastReportedAt: new Date(now.getTime() - 3_600_000),
    similarity: 0.95,
    ...o,
  });
  const input = {
    category: 'WATER_SUPPLY',
    locationKey: 'T:B',
    assetId: null,
    now,
  };

  it('merges a similar report in the same bucket and window', () => {
    expect(decideDuplicate(input, [cand({})], cfg)).toMatchObject({
      duplicate: true,
      ticketId: 't1',
    });
  });

  it('never merges across towers, even with identical text', () => {
    expect(
      decideDuplicate(input, [cand({ locationKey: 'T:C', similarity: 1 })], cfg)
        .duplicate,
    ).toBe(false);
  });

  it('never merges across unrelated categories', () => {
    expect(
      decideDuplicate(input, [cand({ category: 'LIFT', similarity: 1 })], cfg)
        .duplicate,
    ).toBe(false);
  });

  it('treats water supply and plumbing in the same bucket as the same problem', () => {
    expect(
      decideDuplicate(input, [cand({ category: 'PLUMBING' })], cfg),
    ).toMatchObject({ duplicate: true, ticketId: 't1' });
    expect(
      decideDuplicate(
        input,
        [cand({ category: 'PLUMBING', similarity: 0.7 })],
        cfg,
      ).duplicate,
    ).toBe(false);
  });

  it('keeps an open ticket as a duplicate target however old it is', () => {
    expect(
      decideDuplicate(
        input,
        [cand({ lastReportedAt: new Date(now.getTime() - 72 * 3_600_000) })],
        cfg,
      ).duplicate,
    ).toBe(true);
  });

  it('never merges an emergency into a non-emergency ticket on the same lift', () => {
    const lift = {
      ...input,
      category: 'LIFT',
      assetId: 'LIFT-B1',
      safetyRisk: true,
    };
    const noisy = cand({
      category: 'LIFT',
      assetId: 'LIFT-B1',
      safetyRisk: false,
    });
    expect(decideDuplicate(lift, [noisy], cfg).duplicate).toBe(false);
    expect(
      decideDuplicate(lift, [{ ...noisy, safetyRisk: true }], cfg).duplicate,
    ).toBe(true);
  });

  it('applies the time window to resolved tickets', () => {
    expect(
      decideDuplicate(
        input,
        [
          cand({
            status: 'RESOLVED',
            lastReportedAt: new Date(now.getTime() - 25 * 3_600_000),
          }),
        ],
        cfg,
      ).duplicate,
    ).toBe(false);
  });

  it('rejects below-threshold similarity', () => {
    const d = decideDuplicate(input, [cand({ similarity: 0.84 })], cfg);
    expect(d).toMatchObject({ duplicate: false, bestSimilarity: 0.84 });
  });

  it('does not merge different specific assets (Lift B1 vs Lift B2)', () => {
    const i = { ...input, category: 'LIFT', assetId: 'LIFT-B2' };
    expect(
      decideDuplicate(
        i,
        [cand({ category: 'LIFT', assetId: 'LIFT-B1', similarity: 0.99 })],
        cfg,
      ).duplicate,
    ).toBe(false);
    expect(
      decideDuplicate(
        i,
        [cand({ category: 'LIFT', assetId: null, similarity: 0.99 })],
        cfg,
      ).duplicate,
    ).toBe(true);
  });

  it('picks the most similar candidate', () => {
    const d = decideDuplicate(
      input,
      [
        cand({ ticketId: 'a', similarity: 0.9 }),
        cand({ ticketId: 'b', similarity: 0.97 }),
      ],
      cfg,
    );
    expect(d).toMatchObject({ duplicate: true, ticketId: 'b' });
  });
});
