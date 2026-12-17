import { parseEta, ruleParseVendorUpdate } from './vendor-update-rules.js';

// 2:00 pm IST on 17 Dec 2026
const now = new Date('2026-12-17T08:30:00Z');
const ist = (d: Date) =>
  d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: false,
  });

describe('vendor update rules (fallback parser)', () => {
  it.each([
    ['parts aayenge kal', 'AWAITING_PARTS'],
    ['spare part order kiya hai', 'AWAITING_PARTS'],
    ['on the way, 30 min mein pahunch raha', 'IN_PROGRESS'],
    ['technician bhej diya', 'IN_PROGRESS'],
    ['ho gaya, motor change kar diya', 'RESOLVED'],
    ['done, fixed', 'RESOLVED'],
    ['need approval from society for the quotation', 'CANNOT_FIX'],
    ['ok noted', 'ACKNOWLEDGED'],
  ])('%s -> %s', (text, status) => {
    expect(ruleParseVendorUpdate(text, now).status).toBe(status);
  });

  it('flags updates that need the manager', () => {
    expect(
      ruleParseVendorUpdate('access nahi mil raha terrace ka', now)
        .needsManager,
    ).toBe(true);
  });

  it('never carries an ETA on a resolved update', () => {
    expect(ruleParseVendorUpdate('done by 5pm', now).eta).toBeNull();
  });
});

describe('ETA parsing (IST)', () => {
  it('relative durations', () => {
    expect(parseEta('2 ghante mein', now)!.getTime() - now.getTime()).toBe(
      2 * 3_600_000,
    );
    expect(parseEta('30 min', now)!.getTime() - now.getTime()).toBe(
      30 * 60_000,
    );
  });

  it('tomorrow / day parts', () => {
    expect(ist(parseEta('parts aayenge kal', now)!)).toBe('18, 12:00');
    expect(ist(parseEta('kal subah', now)!)).toBe('18, 10:00');
    expect(ist(parseEta('aaj shaam tak', now)!)).toBe('17, 18:00');
    expect(ist(parseEta('parso', now)!)).toBe('19, 12:00');
  });

  it('clock times roll to the next day if already past', () => {
    expect(ist(parseEta('by 5pm', now)!)).toBe('17, 17:00');
    expect(ist(parseEta('by 11 am', now)!)).toBe('18, 11:00');
  });

  it('returns null when no time is stated', () => {
    expect(parseEta('working on it', now)).toBeNull();
  });
});
