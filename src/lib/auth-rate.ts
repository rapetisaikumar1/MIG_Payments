import { prisma } from "@/lib/prisma";

// Failed sign-in counters live in Postgres ("LoginAttempt") so the limit holds across
// serverless instances. All time comparisons use the database clock. "resetAt" is a
// timestamp without time zone holding UTC (as Prisma writes it), hence AT TIME ZONE 'UTC'.

const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;
// Sign-in limits (see loginLimits): 8 per account from one client, 30 per client across all
// accounts (password spraying), 50 per account across all clients (distributed guessing).
const MAX_ATTEMPTS_PER_CLIENT = 30;
const MAX_ATTEMPTS_PER_ACCOUNT = 50;

export class LoginRateLimitError extends Error {}

function tooManyMessage(remainingMs: number): string {
  const minutes = Math.max(1, Math.ceil(remainingMs / 60000));
  return `Too many sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

/**
 * The client's address for rate limiting. On Vercel both headers are set by the platform
 * (a client-sent x-forwarded-for is overwritten). Behind no proxy a client could spoof them,
 * which only moves it to a fresh per-client bucket; the per-account limit still applies.
 */
export function clientAddress(request: Request): string {
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded ? forwarded.slice(0, 64) : "unknown";
}

export type LoginLimit = { key: string; max: number; clearOnSuccess: boolean };

/**
 * A wrong password locks out only that account from that client, so nobody can lock
 * someone else out of their account from another address. A per-client cap stops one
 * client from spraying many accounts; a higher per-account cap bounds guessing that is
 * spread over many addresses.
 */
export function loginLimits(email: string, client: string): LoginLimit[] {
  return [
    { key: `login:${client}:${email}`, max: MAX_ATTEMPTS, clearOnSuccess: true },
    { key: `login-client:${client}`, max: MAX_ATTEMPTS_PER_CLIENT, clearOnSuccess: false },
    { key: `login-account:${email}`, max: MAX_ATTEMPTS_PER_ACCOUNT, clearOnSuccess: true },
  ];
}

/**
 * Counts this attempt against every limit before the password is checked, in one atomic
 * statement, so a burst of parallel requests cannot all pass a check made before any of
 * them was counted. Throws LoginRateLimitError when any limit is exceeded.
 */
export async function reserveLoginAttempt(limits: readonly LoginLimit[]): Promise<void> {
  // Sorted keys: concurrent statements lock rows in the same order (no deadlocks).
  const keys = [...new Set(limits.map((limit) => limit.key))].sort();
  const rows = await prisma.$queryRaw<{ key: string; count: number; remainingMs: number }[]>`
    INSERT INTO "LoginAttempt" ("key", "count", "resetAt")
    SELECT k, 1, (now() AT TIME ZONE 'UTC') + ${WINDOW_MS}::int * interval '1 millisecond'
    FROM unnest(${keys}::text[]) AS k
    ORDER BY k
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "LoginAttempt"."resetAt" < (now() AT TIME ZONE 'UTC')
                     THEN 1 ELSE "LoginAttempt"."count" + 1 END,
      "resetAt" = CASE WHEN "LoginAttempt"."resetAt" < (now() AT TIME ZONE 'UTC')
                       THEN EXCLUDED."resetAt" ELSE "LoginAttempt"."resetAt" END
    RETURNING "key", "count",
      (EXTRACT(EPOCH FROM ("resetAt" - (now() AT TIME ZONE 'UTC'))) * 1000)::float8 AS "remainingMs"`;
  const maxByKey = new Map(limits.map((limit) => [limit.key, limit.max]));
  const exceeded = rows.filter((row) => row.count > (maxByKey.get(row.key) ?? MAX_ATTEMPTS));
  if (exceeded.length) {
    throw new LoginRateLimitError(tooManyMessage(Math.max(...exceeded.map((row) => row.remainingMs))));
  }
}

/**
 * After a successful sign-in: forget the account's failures and do not count this attempt.
 * One statement (atomic, one round trip; a transaction of three would take five): the
 * cleared keys are deleted, and each uncounted key drops by one, its row deleted at 1.
 * The parts touch disjoint rows (different keys, count <= 1 vs > 1).
 */
export async function releaseLoginAttempt(limits: readonly LoginLimit[]): Promise<void> {
  const clear = limits.filter((limit) => limit.clearOnSuccess).map((limit) => limit.key);
  const uncount = limits.filter((limit) => !limit.clearOnSuccess).map((limit) => limit.key);
  await prisma.$executeRaw`
    WITH cleared AS (
      DELETE FROM "LoginAttempt" WHERE "key" = ANY(${clear}::text[])
    ), emptied AS (
      DELETE FROM "LoginAttempt" WHERE "key" = ANY(${uncount}::text[]) AND "count" <= 1
    )
    UPDATE "LoginAttempt" SET "count" = "count" - 1
    WHERE "key" = ANY(${uncount}::text[]) AND "count" > 1`;
}

export async function assertLoginAllowed(key: string): Promise<void> {
  const rows = await prisma.$queryRaw<{ count: number; remainingMs: number }[]>`
    SELECT "count",
           (EXTRACT(EPOCH FROM ("resetAt" - (now() AT TIME ZONE 'UTC'))) * 1000)::float8 AS "remainingMs"
    FROM "LoginAttempt"
    WHERE "key" = ${key}`;
  const current = rows[0];
  if (!current || current.remainingMs < 0) return;
  if (current.count >= MAX_ATTEMPTS) {
    throw new LoginRateLimitError(tooManyMessage(current.remainingMs));
  }
}

export async function recordLoginFailure(key: string): Promise<void> {
  // One atomic statement: start a fresh window when there is no row or the window
  // has expired, otherwise count one more failure in the current window.
  await prisma.$executeRaw`
    INSERT INTO "LoginAttempt" ("key", "count", "resetAt")
    VALUES (${key}, 1, (now() AT TIME ZONE 'UTC') + ${WINDOW_MS}::int * interval '1 millisecond')
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "LoginAttempt"."resetAt" < (now() AT TIME ZONE 'UTC')
                     THEN 1 ELSE "LoginAttempt"."count" + 1 END,
      "resetAt" = CASE WHEN "LoginAttempt"."resetAt" < (now() AT TIME ZONE 'UTC')
                       THEN EXCLUDED."resetAt" ELSE "LoginAttempt"."resetAt" END`;
}

export async function clearLoginFailures(key: string): Promise<void> {
  await prisma.loginAttempt.deleteMany({ where: { key } });
}

/** Drops counters whose window has ended. Run from the daily cron so the table stays small. */
export async function pruneExpiredLoginAttempts(): Promise<void> {
  await prisma.$executeRaw`DELETE FROM "LoginAttempt" WHERE "resetAt" < (now() AT TIME ZONE 'UTC')`;
}
