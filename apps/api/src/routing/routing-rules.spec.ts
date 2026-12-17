import {
  selectVendor,
  isWorkingHour,
  type VendorInfo,
} from './routing-rules.js';
import { ROUTING_RULES, VENDORS } from '../common/society.js';

const vendors = new Map<string, VendorInfo>(VENDORS.map((v) => [v.id, v]));
const rule = (c: string) => ROUTING_RULES.find((r) => r.category === c) ?? null;
// IST = UTC+5:30
const ist = (h: number, m = 0) =>
  new Date(Date.UTC(2026, 11, 17, h, m) - 330 * 60_000);

describe('routing rules', () => {
  it('routes to the primary vendor inside working hours', () => {
    expect(selectVendor(rule('ELECTRICAL'), vendors, ist(11))).toMatchObject({
      vendorId: 'V-VOLT',
      afterHours: false,
    });
  });

  it('routes to the on-call vendor after hours', () => {
    expect(selectVendor(rule('ELECTRICAL'), vendors, ist(23))).toMatchObject({
      vendorId: 'V-POWER',
      afterHours: true,
    });
  });

  it('keeps the primary (queued for morning) when there is no on-call vendor', () => {
    const d = selectVendor(rule('PLUMBING'), vendors, ist(2));
    expect(d).toMatchObject({ vendorId: 'V-AQUA', afterHours: true });
    expect(d.reason).toMatch(/off-hours, no on-call/);
  });

  it('treats 24x7 vendors as always in hours', () => {
    expect(selectVendor(rule('LIFT'), vendors, ist(3))).toMatchObject({
      vendorId: 'V-LIFT',
      afterHours: false,
    });
    expect(selectVendor(rule('GAS'), vendors, ist(3))).toMatchObject({
      vendorId: 'V-GAS',
    });
  });

  it('sends categories without a rule to manual triage', () => {
    expect(selectVendor(rule('OTHER'), vendors, ist(11))).toMatchObject({
      vendorId: null,
    });
  });

  it('uses IST working-hour boundaries (start inclusive, end exclusive)', () => {
    const volt = vendors.get('V-VOLT')!; // 9-18
    expect(isWorkingHour(volt, ist(9))).toBe(true);
    expect(isWorkingHour(volt, ist(8, 59))).toBe(false);
    expect(isWorkingHour(volt, ist(18))).toBe(false);
  });

  it('has a rule for every routable category', () => {
    for (const r of ROUTING_RULES)
      expect(vendors.has(r.primaryVendorId)).toBe(true);
  });
});
