import { istHour } from '../common/time.js';

export interface VendorInfo {
  id: string;
  name: string;
  workStartHour: number;
  workEndHour: number;
  onCall24x7: boolean;
}

export interface RuleInfo {
  category: string;
  primaryVendorId: string;
  onCallVendorId: string | null;
}

export interface RoutingDecision {
  vendorId: string | null;
  reason: string;
  afterHours: boolean;
}

export function isWorkingHour(v: VendorInfo, now: Date): boolean {
  if (v.onCall24x7) return true;
  const h = istHour(now);
  return v.workStartHour <= h && h < v.workEndHour;
}

/**
 * Rules-based routing (category -> vendor). Deterministic, explainable, and
 * free: the LLM is only consulted when the category itself is unknown.
 *  - primary vendor if it is inside its working hours (IST) or is 24x7
 *  - otherwise the rule's on-call vendor
 *  - otherwise the primary anyway, flagged as queued for the next working window
 */
export function selectVendor(
  rule: RuleInfo | null,
  vendors: Map<string, VendorInfo>,
  now: Date,
): RoutingDecision {
  if (!rule)
    return {
      vendorId: null,
      reason: 'no routing rule for category: manual triage',
      afterHours: false,
    };
  const primary = vendors.get(rule.primaryVendorId);
  if (!primary)
    return {
      vendorId: null,
      reason: `primary vendor ${rule.primaryVendorId} missing: manual triage`,
      afterHours: false,
    };
  if (isWorkingHour(primary, now))
    return {
      vendorId: primary.id,
      reason: `rule ${rule.category} -> ${primary.name} (in working hours)`,
      afterHours: false,
    };
  const onCall = rule.onCallVendorId
    ? vendors.get(rule.onCallVendorId)
    : undefined;
  if (onCall && isWorkingHour(onCall, now))
    return {
      vendorId: onCall.id,
      reason: `rule ${rule.category}: ${primary.name} off-hours -> on-call ${onCall.name}`,
      afterHours: true,
    };
  return {
    vendorId: primary.id,
    reason: `rule ${rule.category} -> ${primary.name} (off-hours, no on-call: starts ${String(primary.workStartHour).padStart(2, '0')}:00 IST)`,
    afterHours: true,
  };
}
