import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/generated/prisma/client";

const globalForDb = globalThis as { prisma?: PrismaClient };

function createClient() {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 }),
  });
}

export const db = globalForDb.prisma ?? createClient();
// Keep one connection pool across dev hot reloads.
if (process.env.NODE_ENV !== "production") globalForDb.prisma = db;

export type Tx = Prisma.TransactionClient;
