export interface SlaPolicy {
  priority: string;
  resolveMinutes: number;
  escalateManagerAfterMin: number;
  escalateCommitteeAfterMin: number;
}

export type EscalationTarget = 'VENDOR' | 'MANAGER' | 'COMMITTEE';

export interface EscalationStep {
  /** Level the ticket moves to. */
  level: 1 | 2 | 3;
  target: EscalationTarget;
  /** Minutes until the following step fires, or null at the top of the chain. */
  nextAfterMin: number | null;
}

export function policyFor(priority: string, policies: SlaPolicy[]): SlaPolicy {
  const p = policies.find((x) => x.priority === priority);
  if (!p) throw new Error(`no SLA policy for ${priority}`);
  return p;
}

export function computeDue(
  priority: string,
  from: Date,
  policies: SlaPolicy[],
): Date {
  return new Date(
    from.getTime() + policyFor(priority, policies).resolveMinutes * 60_000,
  );
}

/**
 * Escalation chain on SLA breach:
 *   breach (level 0 -> 1): remind the vendor
 *   +escalateManagerAfterMin (1 -> 2): facility manager
 *   +escalateCommitteeAfterMin (2 -> 3): RWA committee — end of chain
 * Safety tickets start at level 2 (manager alerted at creation), so their
 * first breach goes straight to the committee.
 */
export function nextEscalation(
  currentLevel: number,
  policy: SlaPolicy,
): EscalationStep | null {
  switch (currentLevel) {
    case 0:
      return {
        level: 1,
        target: 'VENDOR',
        nextAfterMin: policy.escalateManagerAfterMin,
      };
    case 1:
      return {
        level: 2,
        target: 'MANAGER',
        nextAfterMin: policy.escalateCommitteeAfterMin,
      };
    case 2:
      return { level: 3, target: 'COMMITTEE', nextAfterMin: null };
    default:
      return null;
  }
}

/** Deterministic job ids make scheduling idempotent and let us cancel/fast-forward per ticket. */
export const slaJobId = (ticketId: string, level: number) =>
  `sla__${ticketId}__${level}`;
export const autoCloseJobId = (ticketId: string) => `autoclose__${ticketId}`;
