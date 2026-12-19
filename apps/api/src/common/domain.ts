// Shared domain vocabulary. Kept as plain string unions (not Prisma enums) so the
// LLM schemas, rule engine and DB all share one source of truth.

export const CATEGORIES = [
  'LIFT',
  'WATER_SUPPLY',
  'PLUMBING',
  'ELECTRICAL',
  'GAS',
  'FIRE_SAFETY',
  'SECURITY',
  'HOUSEKEEPING',
  'PEST_CONTROL',
  'CIVIL',
  'PARKING',
  'OTHER',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const URGENCIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type Urgency = (typeof URGENCIES)[number];

export const SCOPES = ['FLAT', 'FLOOR', 'TOWER', 'COMMON'] as const;
export type Scope = (typeof SCOPES)[number];

export const MESSAGE_KINDS = [
  'complaint',
  'spam',
  'abusive',
  'irrelevant',
] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export const PRIORITIES = ['P1', 'P2', 'P3', 'P4'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const TOWERS = ['A', 'B', 'C', 'D'] as const;

export const COMMON_AREAS = [
  'MAIN_GATE',
  'REAR_GATE',
  'CLUBHOUSE',
  'BASEMENT_PARKING',
  'SWIMMING_POOL',
  'GARDEN',
  'STP',
  'DG_ROOM',
] as const;
export type CommonArea = (typeof COMMON_AREAS)[number];

export const OPEN_STATUSES = [
  'OPEN',
  'NEEDS_TRIAGE',
  'ASSIGNED',
  'IN_PROGRESS',
  'AWAITING_PARTS',
] as const;
export const TICKET_STATUSES = [
  ...OPEN_STATUSES,
  'RESOLVED',
  'CLOSED',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const VENDOR_STATUSES = [
  'ACKNOWLEDGED',
  'IN_PROGRESS',
  'AWAITING_PARTS',
  'RESOLVED',
  'CANNOT_FIX',
] as const;
export type VendorStatus = (typeof VENDOR_STATUSES)[number];

/** Categories whose failures affect a whole tower, so reports from different flats are the same incident. */
export const TOWER_WIDE_CATEGORIES: ReadonlySet<Category> = new Set([
  'LIFT',
  'WATER_SUPPLY',
  'ELECTRICAL',
]);

/**
 * Priority rules (stored as P1..P4, shown as Critical..Low):
 *  - Critical (P1): risk to someone's life or body. Person trapped in a lift,
 *    gas leak, fire/smoke, sparking/live wire, structural collapse, abuse /
 *    violence / threats / harassment, medical emergency. Manager alerted at
 *    once, help desk number sent, tower alerted for building hazards.
 *  - High (P2): an essential service is down for many people: no water, lift
 *    not working, tower power cut, security gap.
 *  - Medium (P3): one flat's daily life is affected: leak, blocked drain,
 *    flat electrical fault, dampness.
 *  - Low (P4): cosmetic or convenience: cleaning, pests, parking, garden.
 */
export const PRIORITY_LABEL: Record<Priority, string> = {
  P1: 'Critical',
  P2: 'High',
  P3: 'Medium',
  P4: 'Low',
};

export function priorityFor(urgency: Urgency, safetyRisk: boolean): Priority {
  if (safetyRisk || urgency === 'CRITICAL') return 'P1';
  if (urgency === 'HIGH') return 'P2';
  if (urgency === 'MEDIUM') return 'P3';
  return 'P4';
}

/** Participants of the simulated inbox. */
export type Participant =
  `resident:${string}` | `vendor:${string}` | 'manager' | 'committee';

export const residentParticipant = (id: string): Participant =>
  `resident:${id}`;
export const vendorParticipant = (id: string): Participant => `vendor:${id}`;
