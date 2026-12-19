import type { Category, Priority, Urgency } from './domain.js';

// Reference data for the fictional "Green Meadows Residency" (6 towers, 600 flats).
// The seed writes this to the DB; services read the DB, tests use it directly.

export const SOCIETY_NAME = 'Green Meadows Residency';
export const FLOORS_PER_TOWER = 25;
export const FLATS_PER_FLOOR = 4;

export interface VendorDef {
  id: string;
  name: string;
  phone: string;
  categories: Category[];
  workStartHour: number;
  workEndHour: number;
  onCall24x7: boolean;
}

export const VENDORS: VendorDef[] = [
  {
    id: 'V-LIFT',
    name: 'Elevate Lift Services',
    phone: '+91-98100-00001',
    categories: ['LIFT'],
    workStartHour: 8,
    workEndHour: 20,
    onCall24x7: true,
  },
  {
    id: 'V-AQUA',
    name: 'AquaFlow Pumps & Plumbing',
    phone: '+91-98100-00002',
    categories: ['WATER_SUPPLY', 'PLUMBING'],
    workStartHour: 8,
    workEndHour: 20,
    onCall24x7: false,
  },
  {
    id: 'V-VOLT',
    name: 'Volt Electricals',
    phone: '+91-98100-00003',
    categories: ['ELECTRICAL'],
    workStartHour: 9,
    workEndHour: 18,
    onCall24x7: false,
  },
  {
    id: 'V-POWER',
    name: 'PowerGen DG & Night Electricals',
    phone: '+91-98100-00004',
    categories: ['ELECTRICAL'],
    workStartHour: 0,
    workEndHour: 24,
    onCall24x7: true,
  },
  {
    id: 'V-SECURE',
    name: 'ShieldForce Security',
    phone: '+91-98100-00005',
    categories: ['SECURITY', 'PARKING', 'FIRE_SAFETY'],
    workStartHour: 0,
    workEndHour: 24,
    onCall24x7: true,
  },
  {
    id: 'V-CLEAN',
    name: 'SparkleClean Facility Services',
    phone: '+91-98100-00006',
    categories: ['HOUSEKEEPING', 'PEST_CONTROL'],
    workStartHour: 7,
    workEndHour: 19,
    onCall24x7: false,
  },
  {
    id: 'V-BUILD',
    name: 'Shree Civil Works',
    phone: '+91-98100-00007',
    categories: ['CIVIL'],
    workStartHour: 9,
    workEndHour: 18,
    onCall24x7: false,
  },
  {
    id: 'V-GAS',
    name: 'SafeGas Emergency Desk',
    phone: '+91-98100-00008',
    categories: ['GAS'],
    workStartHour: 0,
    workEndHour: 24,
    onCall24x7: true,
  },
];

export interface RoutingRuleDef {
  category: Category;
  primaryVendorId: string;
  onCallVendorId: string | null;
  defaultUrgency: Urgency;
  notes?: string;
}

export const ROUTING_RULES: RoutingRuleDef[] = [
  {
    category: 'LIFT',
    primaryVendorId: 'V-LIFT',
    onCallVendorId: 'V-LIFT',
    defaultUrgency: 'HIGH',
  },
  {
    category: 'WATER_SUPPLY',
    primaryVendorId: 'V-AQUA',
    onCallVendorId: 'V-AQUA',
    defaultUrgency: 'HIGH',
    notes: 'AquaFlow keeps a night technician for pumps',
  },
  {
    category: 'PLUMBING',
    primaryVendorId: 'V-AQUA',
    onCallVendorId: null,
    defaultUrgency: 'MEDIUM',
  },
  {
    category: 'ELECTRICAL',
    primaryVendorId: 'V-VOLT',
    onCallVendorId: 'V-POWER',
    defaultUrgency: 'HIGH',
  },
  {
    category: 'GAS',
    primaryVendorId: 'V-GAS',
    onCallVendorId: 'V-GAS',
    defaultUrgency: 'CRITICAL',
  },
  {
    category: 'FIRE_SAFETY',
    primaryVendorId: 'V-SECURE',
    onCallVendorId: 'V-SECURE',
    defaultUrgency: 'CRITICAL',
  },
  {
    category: 'SECURITY',
    primaryVendorId: 'V-SECURE',
    onCallVendorId: 'V-SECURE',
    defaultUrgency: 'MEDIUM',
  },
  {
    category: 'PARKING',
    primaryVendorId: 'V-SECURE',
    onCallVendorId: 'V-SECURE',
    defaultUrgency: 'LOW',
  },
  {
    category: 'HOUSEKEEPING',
    primaryVendorId: 'V-CLEAN',
    onCallVendorId: null,
    defaultUrgency: 'LOW',
  },
  {
    category: 'PEST_CONTROL',
    primaryVendorId: 'V-CLEAN',
    onCallVendorId: null,
    defaultUrgency: 'LOW',
  },
  {
    category: 'CIVIL',
    primaryVendorId: 'V-BUILD',
    onCallVendorId: null,
    defaultUrgency: 'MEDIUM',
  },
];

export interface SlaPolicyDef {
  priority: Priority;
  resolveMinutes: number;
  escalateManagerAfterMin: number;
  escalateCommitteeAfterMin: number;
}

export const SLA_POLICIES: SlaPolicyDef[] = [
  {
    // Critical: the manager is alerted at creation; this is the backstop.
    priority: 'P1',
    resolveMinutes: 30,
    escalateManagerAfterMin: 10,
    escalateCommitteeAfterMin: 15,
  },
  {
    priority: 'P2',
    resolveMinutes: 4 * 60,
    escalateManagerAfterMin: 60,
    escalateCommitteeAfterMin: 120,
  },
  {
    priority: 'P3',
    resolveMinutes: 24 * 60,
    escalateManagerAfterMin: 4 * 60,
    escalateCommitteeAfterMin: 8 * 60,
  },
  {
    priority: 'P4',
    resolveMinutes: 72 * 60,
    escalateManagerAfterMin: 12 * 60,
    escalateCommitteeAfterMin: 24 * 60,
  },
];

export const ASSETS = [
  ...['A', 'B', 'C', 'D'].flatMap((t) => [
    {
      id: `LIFT-${t}1`,
      type: 'LIFT',
      name: `Tower ${t} Lift 1`,
      towerId: t,
      location: `Tower ${t} lobby (left)`,
    },
    {
      id: `LIFT-${t}2`,
      type: 'LIFT',
      name: `Tower ${t} Lift 2`,
      towerId: t,
      location: `Tower ${t} lobby (right)`,
    },
    {
      id: `PUMP-${t}`,
      type: 'PUMP',
      name: `Tower ${t} booster pump`,
      towerId: t,
      location: `Tower ${t} terrace tank`,
    },
  ]),
  {
    id: 'DG-1',
    type: 'DG',
    name: 'DG set 1 (500 kVA)',
    towerId: null,
    location: 'DG room',
  },
  {
    id: 'DG-2',
    type: 'DG',
    name: 'DG set 2 (500 kVA)',
    towerId: null,
    location: 'DG room',
  },
  {
    id: 'GATE-MAIN',
    type: 'GATE',
    name: 'Main gate boom barrier',
    towerId: null,
    location: 'Main gate',
  },
  {
    id: 'GATE-REAR',
    type: 'GATE',
    name: 'Rear gate boom barrier',
    towerId: null,
    location: 'Rear gate',
  },
  {
    id: 'STP-1',
    type: 'STP',
    name: 'Sewage treatment plant',
    towerId: null,
    location: 'STP',
  },
  {
    id: 'TRANSFORMER-1',
    type: 'TRANSFORMER',
    name: 'Main transformer',
    towerId: null,
    location: 'Substation',
  },
];
