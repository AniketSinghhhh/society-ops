import {
  computeDue,
  nextEscalation,
  policyFor,
  slaJobId,
} from './sla-policy.js';
import { SLA_POLICIES } from '../common/society.js';

describe('SLA policy', () => {
  const t0 = new Date('2026-12-17T10:00:00Z');

  it('computes due time per priority', () => {
    expect(computeDue('P1', t0, SLA_POLICIES).toISOString()).toBe(
      '2026-12-17T11:00:00.000Z',
    );
    expect(computeDue('P2', t0, SLA_POLICIES).toISOString()).toBe(
      '2026-12-17T14:00:00.000Z',
    );
    expect(computeDue('P4', t0, SLA_POLICIES).toISOString()).toBe(
      '2026-12-20T10:00:00.000Z',
    );
  });

  it('throws for an unknown priority', () => {
    expect(() => policyFor('P9', SLA_POLICIES)).toThrow();
  });
});

describe('escalation chain', () => {
  const p2 = policyFor('P2', SLA_POLICIES);

  it('walks vendor -> manager -> committee, then stops', () => {
    const s1 = nextEscalation(0, p2);
    expect(s1).toEqual({
      level: 1,
      target: 'VENDOR',
      nextAfterMin: p2.escalateManagerAfterMin,
    });
    const s2 = nextEscalation(s1!.level, p2);
    expect(s2).toEqual({
      level: 2,
      target: 'MANAGER',
      nextAfterMin: p2.escalateCommitteeAfterMin,
    });
    const s3 = nextEscalation(s2!.level, p2);
    expect(s3).toEqual({ level: 3, target: 'COMMITTEE', nextAfterMin: null });
    expect(nextEscalation(3, p2)).toBeNull();
  });

  it('safety tickets (already at manager level) go straight to the committee on breach', () => {
    expect(nextEscalation(2, policyFor('P1', SLA_POLICIES))?.target).toBe(
      'COMMITTEE',
    );
  });

  it('uses deterministic, colon-free job ids', () => {
    expect(slaJobId('abc', 2)).toBe('sla__abc__2');
    expect(slaJobId('abc', 2)).not.toContain(':');
  });
});
