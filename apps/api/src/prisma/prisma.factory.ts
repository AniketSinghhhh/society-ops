import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

export type Db = InstanceType<typeof PrismaClient>;

/** Prisma 7 client over the pg driver adapter. Used by Nest and by standalone scripts (seed, eval). */
export function createPrismaClient(
  connectionString = process.env.DATABASE_URL,
): Db {
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

/** pgvector literal for raw SQL: '[0.1,0.2,...]'. */
export function toVectorLiteral(v: number[]): string {
  return `[${v.map((x) => (Number.isFinite(x) ? x.toFixed(6) : '0')).join(',')}]`;
}
