import { prisma } from "@/lib/prisma";

// Failed sign-in counters live in Postgres ("LoginAttempt") so the limit holds across
// serverless instances. All time comparisons use the database clock. "resetAt" is a
// timestamp without time zone holding UTC (as Prisma writes it), hence AT TIME ZONE 'UTC'.

const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;

export class LoginRateLimitError extends Error {}

export async function assertLoginAllowed(key: string): Promise<void> {
  const rows = await prisma.$queryRaw<{ count: number; remainingMs: number }[]>`
    SELECT "count",
           (EXTRACT(EPOCH FROM ("resetAt" - (now() AT TIME ZONE 'UTC'))) * 1000)::float8 AS "remainingMs"
    FROM "LoginAttempt"
    WHERE "key" = ${key}`;
  const current = rows[0];
  if (!current || current.remainingMs < 0) return;
  if (current.count >= MAX_ATTEMPTS) {
    const minutes = Math.max(1, Math.ceil(current.remainingMs / 60000));
    throw new LoginRateLimitError(`Too many sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`);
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
