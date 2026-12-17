import type { Db } from '../prisma/prisma.factory.js';

// All numbers are computed in SQL. The LLM never counts or computes anything;
// it only turns these rows into a short committee summary.

export interface RecurringFailure {
  assetId: string;
  assetName: string;
  assetType: string;
  towerId: string | null;
  failures: number;
  firstAt: Date;
  lastAt: Date;
  avgHoursToFix: number | null;
}

export interface Hotspot {
  towerId: string | null;
  category: string;
  tickets: number;
  reporters: number;
}

export interface VendorPerformance {
  vendorId: string;
  vendorName: string;
  tickets: number;
  resolved: number;
  withinSla: number;
  breached: number;
  pctWithinSla: number | null;
  avgHoursToResolve: number | null;
  medianHoursToResolve: number | null;
  openNow: number;
  overdueNow: number;
}

export interface Volume {
  last7: number;
  prev7: number;
  reportsLast7: number;
  duplicatesMergedLast7: number;
  safetyLast7: number;
  byCategoryLast7: { category: string; tickets: number }[];
}

export async function recurringFailures(
  db: Db,
  windowDays: number,
  minFailures: number,
): Promise<RecurringFailure[]> {
  const rows = await db.$queryRawUnsafe<any[]>(
    `SELECT a.id AS "assetId", a.name AS "assetName", a.type AS "assetType", a."towerId",
            count(*)::int AS failures, min(t."createdAt") AS "firstAt", max(t."createdAt") AS "lastAt",
            round(avg(extract(epoch FROM (t."resolvedAt" - t."createdAt")) / 3600)::numeric, 1)::float8 AS "avgHoursToFix"
       FROM "Ticket" t JOIN "Asset" a ON a.id = t."assetId"
      WHERE t."createdAt" >= now() - make_interval(days => $1::int)
      GROUP BY a.id
     HAVING count(*) >= $2::int
      ORDER BY failures DESC, "lastAt" DESC`,
    windowDays,
    minFailures,
  );
  return rows;
}

/** Same tower + category recurring without a specific asset (e.g. Tower C water). */
export async function hotspots(
  db: Db,
  windowDays: number,
  minTickets: number,
): Promise<Hotspot[]> {
  return db.$queryRawUnsafe<any[]>(
    `SELECT t."towerId", t.category, count(*)::int AS tickets, coalesce(sum(t."reporterCount"), 0)::int AS reporters
       FROM "Ticket" t
      WHERE t."createdAt" >= now() - make_interval(days => $1::int)
      GROUP BY t."towerId", t.category
     HAVING count(*) >= $2::int
      ORDER BY tickets DESC
      LIMIT 8`,
    windowDays,
    minTickets,
  );
}

export async function vendorPerformance(
  db: Db,
  windowDays: number,
): Promise<VendorPerformance[]> {
  return db.$queryRawUnsafe<any[]>(
    `WITH w AS (
       SELECT t.*, (t."resolvedAt" IS NOT NULL) AS is_resolved,
              CASE WHEN t."resolvedAt" IS NOT NULL THEN extract(epoch FROM (t."resolvedAt" - t."createdAt")) / 3600 END AS hours
         FROM "Ticket" t
        WHERE t."vendorId" IS NOT NULL AND t."createdAt" >= now() - make_interval(days => $1::int)
     )
     SELECT v.id AS "vendorId", v.name AS "vendorName",
            count(w.id)::int AS tickets,
            count(*) FILTER (WHERE w.is_resolved)::int AS resolved,
            count(*) FILTER (WHERE w.is_resolved AND w."resolvedAt" <= w."slaDueAt")::int AS "withinSla",
            count(*) FILTER (WHERE w."slaBreachedAt" IS NOT NULL OR (w.is_resolved AND w."resolvedAt" > w."slaDueAt") OR (NOT w.is_resolved AND now() > w."slaDueAt"))::int AS breached,
            round(100.0 * count(*) FILTER (WHERE w.is_resolved AND w."resolvedAt" <= w."slaDueAt") / NULLIF(count(*) FILTER (WHERE w.is_resolved), 0), 1)::float8 AS "pctWithinSla",
            round(avg(w.hours)::numeric, 1)::float8 AS "avgHoursToResolve",
            round((percentile_cont(0.5) WITHIN GROUP (ORDER BY w.hours))::numeric, 1)::float8 AS "medianHoursToResolve",
            count(*) FILTER (WHERE w.status NOT IN ('RESOLVED', 'CLOSED'))::int AS "openNow",
            count(*) FILTER (WHERE w.status NOT IN ('RESOLVED', 'CLOSED') AND now() > w."slaDueAt")::int AS "overdueNow"
       FROM "Vendor" v LEFT JOIN w ON w."vendorId" = v.id
      GROUP BY v.id
      ORDER BY "pctWithinSla" ASC NULLS LAST`,
    windowDays,
  );
}

export async function volume(db: Db): Promise<Volume> {
  const [v] = await db.$queryRawUnsafe<any[]>(
    `SELECT count(*) FILTER (WHERE "createdAt" >= now() - interval '7 days')::int AS last7,
            count(*) FILTER (WHERE "createdAt" < now() - interval '7 days' AND "createdAt" >= now() - interval '14 days')::int AS prev7,
            coalesce(sum("reporterCount") FILTER (WHERE "createdAt" >= now() - interval '7 days'), 0)::int AS "reportsLast7",
            coalesce(sum("reporterCount" - 1) FILTER (WHERE "createdAt" >= now() - interval '7 days'), 0)::int AS "duplicatesMergedLast7",
            count(*) FILTER (WHERE "createdAt" >= now() - interval '7 days' AND "safetyRisk")::int AS "safetyLast7"
       FROM "Ticket"`,
  );
  const byCategoryLast7 = await db.$queryRawUnsafe<any[]>(
    `SELECT category, count(*)::int AS tickets FROM "Ticket" WHERE "createdAt" >= now() - interval '7 days' GROUP BY category ORDER BY tickets DESC`,
  );
  return { ...v, byCategoryLast7 };
}
