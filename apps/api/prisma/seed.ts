/* Seeds a fictional society: 6 towers, 600 flats/residents, assets, 8 vendors,
 * routing rules, SLA policies and ~3 months of closed complaint history with
 * deliberate recurring failures (Lift B2 weekly, Tower D pump, main gate barrier)
 * and uneven vendor SLA performance, so the insights job has something to find.
 *
 * Run: pnpm seed   (wipes and recreates all data; deterministic)
 */
import { createPrismaClient } from '../src/prisma/prisma.factory.js';
import {
  ASSETS,
  FLATS_PER_FLOOR,
  FLOORS_PER_TOWER,
  ROUTING_RULES,
  SLA_POLICIES,
  VENDORS,
} from '../src/common/society.js';
import {
  TOWERS,
  priorityFor,
  type Category,
  type Urgency,
} from '../src/common/domain.js';

const db = createPrismaClient();

// Deterministic PRNG (mulberry32) so every seed produces identical data.
let s = 20261217;
const rand = () => {
  s |= 0;
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T>(a: readonly T[]): T => a[Math.floor(rand() * a.length)];
const between = (lo: number, hi: number) => lo + rand() * (hi - lo);

const FIRST = [
  'Aarav',
  'Priya',
  'Rohan',
  'Ananya',
  'Vikram',
  'Sneha',
  'Arjun',
  'Kavya',
  'Rahul',
  'Meera',
  'Aditya',
  'Isha',
  'Karan',
  'Pooja',
  'Siddharth',
  'Neha',
  'Manish',
  'Divya',
  'Amit',
  'Ritu',
  'Sanjay',
  'Fatima',
  'Imran',
  'Gurpreet',
  'Harpreet',
  'Lakshmi',
  'Venkat',
  'Deepak',
  'Nisha',
  'Tanvi',
];
const LAST = [
  'Sharma',
  'Verma',
  'Iyer',
  'Reddy',
  'Singh',
  'Gupta',
  'Khan',
  'Nair',
  'Mehta',
  'Patel',
  'Das',
  'Joshi',
  'Kapoor',
  'Malhotra',
  'Bose',
  'Chopra',
  'Agarwal',
  'Pillai',
  'Saxena',
  'Bhatia',
];

// What each category's history looks like.
const HISTORY: Record<
  string,
  {
    weight: number;
    issues: string[];
    urgency: Urgency;
    scope: 'FLAT' | 'TOWER' | 'COMMON';
  }
> = {
  LIFT: {
    weight: 10,
    issues: [
      'lift not working',
      'lift door not closing',
      'lift stuck between floors',
      'lift making grinding noise',
    ],
    urgency: 'HIGH',
    scope: 'TOWER',
  },
  WATER_SUPPLY: {
    weight: 10,
    issues: ['no water supply', 'low water pressure', 'muddy water from taps'],
    urgency: 'HIGH',
    scope: 'TOWER',
  },
  PLUMBING: {
    weight: 14,
    issues: [
      'bathroom tap leaking',
      'kitchen sink blocked',
      'seepage from ceiling',
      'flush not working',
    ],
    urgency: 'MEDIUM',
    scope: 'FLAT',
  },
  ELECTRICAL: {
    weight: 10,
    issues: [
      'corridor lights not working',
      'power cut in tower',
      'MCB tripping repeatedly',
    ],
    urgency: 'HIGH',
    scope: 'TOWER',
  },
  HOUSEKEEPING: {
    weight: 12,
    issues: [
      'garbage not collected',
      'staircase not cleaned',
      'lobby floor dirty',
    ],
    urgency: 'LOW',
    scope: 'TOWER',
  },
  PEST_CONTROL: {
    weight: 5,
    issues: [
      'cockroaches in kitchen',
      'mosquito breeding near garden',
      'rats in basement',
    ],
    urgency: 'LOW',
    scope: 'FLAT',
  },
  SECURITY: {
    weight: 6,
    issues: [
      'unknown person roaming',
      'guard absent at gate',
      'CCTV not working',
    ],
    urgency: 'MEDIUM',
    scope: 'COMMON',
  },
  CIVIL: {
    weight: 6,
    issues: [
      'wall crack in lobby',
      'broken tile in corridor',
      'dampness on wall',
    ],
    urgency: 'MEDIUM',
    scope: 'FLAT',
  },
  PARKING: {
    weight: 4,
    issues: ['car parked in my slot', 'basement parking lights off'],
    urgency: 'LOW',
    scope: 'COMMON',
  },
};

// How each vendor tends to perform: resolution time as a multiple of the SLA.
const VENDOR_SPEED: Record<string, [number, number]> = {
  'V-LIFT': [0.5, 1.9], // breaches often — the insight should flag this
  'V-AQUA': [0.3, 1.1],
  'V-VOLT': [0.3, 1.2],
  'V-POWER': [0.2, 0.9],
  'V-SECURE': [0.2, 0.8],
  'V-CLEAN': [0.4, 1.5],
  'V-BUILD': [0.5, 1.6],
  'V-GAS': [0.1, 0.5],
};

async function wipe() {
  // Order matters for FKs.
  await db.auditLog.deleteMany();
  await db.agentRun.deleteMany();
  await db.chatMessage.deleteMany();
  await db.ticketEvent.deleteMany();
  await db.ticketReporter.deleteMany();
  await db.message.deleteMany();
  await db.ticket.deleteMany();
  await db.insightReport.deleteMany();
  await db.routingRule.deleteMany();
  await db.slaPolicy.deleteMany();
  await db.vendor.deleteMany();
  await db.asset.deleteMany();
  await db.resident.deleteMany();
  await db.flat.deleteMany();
  await db.tower.deleteMany();
  await db.$executeRawUnsafe(
    'ALTER SEQUENCE "Ticket_number_seq" RESTART WITH 1001',
  );
}

async function main() {
  console.log('Wiping existing data…');
  await wipe();

  await db.tower.createMany({
    data: TOWERS.map((t) => ({
      id: t,
      name: `Tower ${t}`,
      floors: FLOORS_PER_TOWER,
      flatsPerFloor: FLATS_PER_FLOOR,
    })),
  });

  const flats: {
    id: string;
    towerId: string;
    floor: number;
    number: string;
  }[] = [];
  for (const t of TOWERS)
    for (let f = 1; f <= FLOORS_PER_TOWER; f++)
      for (let n = 1; n <= FLATS_PER_FLOOR; n++) {
        const number = `${f}${String(n).padStart(2, '0')}`;
        flats.push({ id: `${t}-${number}`, towerId: t, floor: f, number });
      }
  await db.flat.createMany({ data: flats });

  const residents = flats.map((f, i) => ({
    id: `R-${f.id}`,
    name: `${pick(FIRST)} ${pick(LAST)}`,
    phone: `+91-9${String(800000000 + i * 7919).slice(0, 9)}`,
    flatId: f.id,
  }));
  await db.resident.createMany({ data: residents });

  await db.asset.createMany({ data: ASSETS });
  await db.vendor.createMany({ data: VENDORS });
  await db.routingRule.createMany({ data: ROUTING_RULES });
  await db.slaPolicy.createMany({ data: SLA_POLICIES });
  console.log(
    `Created ${TOWERS.length} towers, ${flats.length} flats, ${residents.length} residents, ${ASSETS.length} assets, ${VENDORS.length} vendors`,
  );

  // ── 3 months of closed history ──
  const now = Date.now();
  const DAY = 86_400_000;
  const slaByPriority = new Map(SLA_POLICIES.map((p) => [p.priority, p]));
  const ruleByCat = new Map(ROUTING_RULES.map((r) => [r.category, r]));

  type Hist = {
    category: Category;
    issue: string;
    towerId: string | null;
    assetId: string | null;
    createdAt: Date;
    commonArea?: string;
  };
  const hist: Hist[] = [];

  const cats = Object.entries(HISTORY);
  const totalWeight = cats.reduce((a, [, c]) => a + c.weight, 0);
  for (let i = 0; i < 320; i++) {
    let r = rand() * totalWeight;
    const [cat, def] = cats.find(([, c]) => (r -= c.weight) < 0) ?? cats[0];
    const towerId = def.scope === 'COMMON' ? null : pick(TOWERS);
    let assetId: string | null = null;
    // Background lift/water failures spread across all assets — below the recurrence threshold.
    if (cat === 'LIFT' && towerId)
      assetId = `LIFT-${towerId}${rand() < 0.5 ? 1 : 2}`;
    if (cat === 'WATER_SUPPLY' && towerId && rand() < 0.25)
      assetId = `PUMP-${towerId}`;
    if (assetId === 'LIFT-B2' || assetId === 'PUMP-D') assetId = null;
    hist.push({
      category: cat as Category,
      issue: pick(def.issues),
      towerId,
      assetId,
      createdAt: new Date(now - between(2, 90) * DAY),
      commonArea:
        def.scope === 'COMMON'
          ? pick(['MAIN_GATE', 'BASEMENT_PARKING', 'CLUBHOUSE'])
          : undefined,
    });
  }
  // Injected recurring failures.
  for (let d = 88; d > 1.5; d -= between(5, 6.5))
    hist.push({
      category: 'LIFT',
      issue: pick([
        'lift stuck between floors',
        'lift not working',
        'lift door not closing',
      ]),
      towerId: 'B',
      assetId: 'LIFT-B2',
      createdAt: new Date(now - d * DAY),
    });
  for (const d of [80, 52, 26, 17, 9, 4])
    hist.push({
      category: 'WATER_SUPPLY',
      issue: 'no water supply',
      towerId: 'D',
      assetId: 'PUMP-D',
      createdAt: new Date(now - (d + rand()) * DAY),
    });
  for (const d of [24, 13, 5])
    hist.push({
      category: 'SECURITY',
      issue: 'main gate boom barrier not opening',
      towerId: null,
      assetId: 'GATE-MAIN',
      commonArea: 'MAIN_GATE',
      createdAt: new Date(now - (d + rand()) * DAY),
    });
  for (const d of [61, 19])
    hist.push({
      category: 'ELECTRICAL',
      issue: 'DG did not start during power cut',
      towerId: null,
      assetId: 'DG-1',
      commonArea: 'DG_ROOM',
      createdAt: new Date(now - (d + rand()) * DAY),
    });

  hist.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const tickets: any[] = [];
  const reporters: any[] = [];
  const events: any[] = [];
  hist.forEach((h, i) => {
    const def = HISTORY[h.category] ?? { urgency: 'HIGH' as Urgency };
    const urgency = def.urgency;
    const priority = priorityFor(urgency, false);
    const sla = slaByPriority.get(priority)!;
    const rule = ruleByCat.get(h.category)!;
    const vendorId = rule.primaryVendorId;
    const [lo, hi] = VENDOR_SPEED[vendorId];
    const slaDueAt = new Date(
      h.createdAt.getTime() + sla.resolveMinutes * 60_000,
    );
    const resolvedAt = new Date(
      h.createdAt.getTime() + sla.resolveMinutes * 60_000 * between(lo, hi),
    );
    const breached = resolvedAt > slaDueAt;
    const closedAt = new Date(
      resolvedAt.getTime() + between(0.2, 30) * 3_600_000,
    );
    const id = `hist-${String(i).padStart(4, '0')}`;
    const tower = h.towerId;
    const flat = tower
      ? flats.filter((f) => f.towerId === tower)[Math.floor(rand() * 100)]
      : pick(flats);
    const scope = h.commonArea
      ? 'COMMON'
      : HISTORY[h.category]?.scope === 'FLAT'
        ? 'FLAT'
        : 'TOWER';
    const nReporters = scope === 'FLAT' ? 1 : 1 + Math.floor(rand() * 6);
    tickets.push({
      id,
      category: h.category,
      issue: h.issue,
      summary: `${h.issue}${tower ? ` in Tower ${tower}` : h.commonArea ? ` at ${h.commonArea.replace('_', ' ').toLowerCase()}` : ''}`,
      towerId: tower,
      floor: scope === 'FLAT' ? flat.floor : null,
      flatId: scope === 'FLAT' ? flat.id : null,
      commonArea: h.commonArea ?? null,
      scope,
      locationKey:
        scope === 'COMMON'
          ? `C:${h.commonArea}`
          : scope === 'FLAT'
            ? `F:${flat.id}`
            : `T:${tower}`,
      assetId: h.assetId,
      urgency,
      priority,
      status: 'CLOSED',
      vendorId,
      routingReason: 'rules: primary vendor (historical)',
      escalationLevel: breached
        ? resolvedAt.getTime() - slaDueAt.getTime() >
          sla.escalateManagerAfterMin * 60_000
          ? 2
          : 1
        : 0,
      slaDueAt,
      slaBreachedAt: breached ? slaDueAt : null,
      reporterCount: nReporters,
      lastReportedAt: h.createdAt,
      resolvedAt,
      closedAt,
      closeReason:
        rand() < 0.7 ? 'RESIDENT_CONFIRMED' : 'AUTO_CLOSED_NO_RESPONSE',
      createdAt: h.createdAt,
      isHistorical: true,
    });
    const seen = new Set<string>();
    for (let k = 0; k < nReporters; k++) {
      const f =
        k === 0 || !tower
          ? flat
          : flats.filter((x) => x.towerId === tower)[Math.floor(rand() * 100)];
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      reporters.push({
        ticketId: id,
        residentId: `R-${f.id}`,
        isOriginal: k === 0,
        createdAt: h.createdAt,
      });
    }
    tickets[tickets.length - 1].reporterCount = seen.size;
    events.push(
      {
        ticketId: id,
        type: 'CREATED',
        actor: 'agent',
        createdAt: h.createdAt,
        data: { historical: true },
      },
      {
        ticketId: id,
        type: 'ASSIGNED',
        actor: 'agent',
        createdAt: h.createdAt,
        data: { vendorId },
      },
      {
        ticketId: id,
        type: 'RESOLVED',
        actor: `vendor:${vendorId}`,
        createdAt: resolvedAt,
      },
      { ticketId: id, type: 'CLOSED', actor: 'system', createdAt: closedAt },
    );
  });
  await db.ticket.createMany({ data: tickets });
  await db.ticketReporter.createMany({ data: reporters });
  await db.ticketEvent.createMany({ data: events });
  console.log(
    `Created ${tickets.length} historical tickets, ${reporters.length} reporter links`,
  );
}

main()
  .then(() => db.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await db.$disconnect();
    process.exit(1);
  });
