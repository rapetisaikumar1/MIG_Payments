import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient; prismaKeepWarm?: boolean };

// One client per server process. Next bundles each route separately, so without the
// global every route chunk would start its own query engine and its own pool.
export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

globalForPrisma.prisma = prisma;

// Opening a pooled connection to the database (TCP, TLS, pooler and Postgres auth) takes
// about 1.4 s, ten times a query. Prisma closes connections idle for 5 minutes, so on a
// quiet long-running server most requests that run queries side by side would open new
// ones. Using every pool connection every 2 minutes keeps them all open (and replaces any
// that broke) without affecting what any query returns. Production server only: not
// during `next build`, in dev or in tests.
const KEEP_WARM_MS = 2 * 60 * 1000;

function poolSize(): number {
  try {
    const limit = Number(new URL(process.env.DATABASE_URL ?? "").searchParams.get("connection_limit"));
    return Number.isInteger(limit) && limit > 0 ? Math.min(limit, 10) : 5;
  } catch {
    return 5;
  }
}

function keepPoolWarm() {
  if (process.env.NODE_ENV !== "production" || process.env.NEXT_PHASE === "phase-production-build") return;
  if (globalForPrisma.prismaKeepWarm) return;
  globalForPrisma.prismaKeepWarm = true;
  const size = poolSize();
  // Run side by side, so each takes its own connection (opening it if needed).
  const ping = () =>
    Promise.all(Array.from({ length: size }, () => prisma.$queryRaw`SELECT 1`)).catch(() => {
      // A failed ping is retried on the next tick; requests report their own errors.
    });
  void ping();
  setInterval(ping, KEEP_WARM_MS).unref();
}

keepPoolWarm();
