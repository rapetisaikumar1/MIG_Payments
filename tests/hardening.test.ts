import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { assertLoginAllowed, clearLoginFailures, recordLoginFailure } from "@/lib/auth-rate";
import { createConsultant } from "@/lib/services/consultants";
import { createPlan, updatePlan } from "@/lib/services/plans";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { asActor, makeUser, resetDb } from "./helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
    set: () => {},
    delete: () => {},
  }),
}));

function login(email: string, password: string) {
  return loginRoute(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    }),
  );
}

beforeEach(async () => {
  await resetDb();
});

describe("login rate limiting (Postgres-backed)", () => {
  it("blocks the 9th attempt after 8 failures in the window, and a success clears the counter", async () => {
    await makeUser("SUPER_ADMIN", "admin@example.com");
    for (let i = 0; i < 8; i += 1) {
      const res = await login("admin@example.com", "wrong-password");
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("Email or password is incorrect");
    }
    // Counted per account from this client (no proxy headers in tests: "unknown").
    const row = await prisma.loginAttempt.findUnique({ where: { key: "login:unknown:admin@example.com" } });
    expect(row?.count).toBe(8);

    const blocked = await login("admin@example.com", "Testpass123");
    expect(blocked.status).toBe(400);
    expect((await blocked.json()).error).toBe("Too many sign-in attempts. Try again in 10 minutes.");

    // Once the window has passed, the right password works and clears the row.
    await prisma.$executeRaw`UPDATE "LoginAttempt" SET "resetAt" = "resetAt" - interval '11 minutes'`;
    const ok = await login("admin@example.com", "Testpass123");
    expect(ok.status).toBe(200);
    expect(await prisma.loginAttempt.count()).toBe(0);
  });

  it("counts atomically, restarts an expired window and reports remaining minutes", async () => {
    const key = "someone@example.com";
    await expect(assertLoginAllowed(key)).resolves.toBeUndefined();
    await Promise.all(Array.from({ length: 8 }, () => recordLoginFailure(key)));
    expect((await prisma.loginAttempt.findUniqueOrThrow({ where: { key } })).count).toBe(8);

    await prisma.$executeRaw`UPDATE "LoginAttempt" SET "resetAt" = (now() AT TIME ZONE 'UTC') + interval '30 seconds'`;
    await expect(assertLoginAllowed(key)).rejects.toThrow("Too many sign-in attempts. Try again in 1 minute.");

    await prisma.$executeRaw`UPDATE "LoginAttempt" SET "resetAt" = (now() AT TIME ZONE 'UTC') - interval '1 second'`;
    await expect(assertLoginAllowed(key)).resolves.toBeUndefined();
    await recordLoginFailure(key);
    const restarted = await prisma.loginAttempt.findUniqueOrThrow({ where: { key } });
    expect(restarted.count).toBe(1);
    const minutesLeft = (restarted.resetAt.getTime() - Date.now()) / 60000;
    expect(minutesLeft).toBeGreaterThan(9);
    expect(minutesLeft).toBeLessThanOrEqual(10.1);

    await clearLoginFailures(key);
    expect(await prisma.loginAttempt.count()).toBe(0);
  });
});

describe("plan schedule renumbering", () => {
  async function setup() {
    const admin = asActor(await makeUser("SUPER_ADMIN"));
    const consultant = await createConsultant(admin, {
      name: "Reorder Person",
      phone: "+1 416 555 0101",
      email: "reorder@example.com",
      currency: "USD",
    });
    const plan = await createPlan(admin, consultant.id, {
      label: "Reorder plan",
      instalments: [
        { dueDate: "2026-02-01", amountCents: 1_000 },
        { dueDate: "2026-03-01", amountCents: 2_000 },
        { dueDate: "2026-04-01", amountCents: 3_000 },
      ],
    });
    return { admin, plan };
  }

  it("adds an instalment dated before the existing ones", async () => {
    const { admin, plan } = await setup();
    const updated = await updatePlan(admin, plan.id, {
      instalments: [
        { dueDate: "2026-01-01", amountCents: 500 },
        ...plan.instalments.map((row) => ({ id: row.id, dueDate: row.dueDate, amountCents: row.amountDueCents })),
      ],
    });
    expect(updated.instalments.map((row) => [row.sequence, row.dueDate, row.amountDueCents])).toEqual([
      [1, "2026-01-01", 500],
      [2, "2026-02-01", 1_000],
      [3, "2026-03-01", 2_000],
      [4, "2026-04-01", 3_000],
    ]);
    expect(updated.instalments.slice(1).map((row) => row.id)).toEqual(plan.instalments.map((row) => row.id));
    expect(updated.totalAmountCents).toBe(6_500);
  });

  it("swaps the dates of two existing instalments", async () => {
    const { admin, plan } = await setup();
    const [first, second, third] = plan.instalments;
    const updated = await updatePlan(admin, plan.id, {
      instalments: [
        { id: first.id, dueDate: "2026-03-15", amountCents: first.amountDueCents },
        { id: second.id, dueDate: "2026-01-15", amountCents: second.amountDueCents },
        { id: third.id, dueDate: third.dueDate, amountCents: third.amountDueCents },
      ],
    });
    expect(updated.instalments.map((row) => [row.id, row.sequence, row.dueDate])).toEqual([
      [second.id, 1, "2026-01-15"],
      [first.id, 2, "2026-03-15"],
      [third.id, 3, "2026-04-01"],
    ]);
    const audit = await prisma.auditLog.findMany({ where: { entityType: "PaymentPlan", action: "UPDATE" } });
    expect(audit).toHaveLength(1);
  });
});

describe("database guarantees", () => {
  it("rolls back the change when its audit row cannot be written", async () => {
    const ghost = { ...asActor(await makeUser("SUPER_ADMIN", "real@example.com")), id: "no-such-user", email: "ghost@example.com" };
    await expect(
      createConsultant(ghost, { name: "Never Saved", phone: "+1 416 555 0102", email: "never@example.com", currency: "CAD" }),
    ).rejects.toThrow();
    expect(await prisma.consultant.count()).toBe(0);
  });

  it("rejects negative amounts and non-positive sequences", async () => {
    const { plan } = await (async () => {
      const admin = asActor(await makeUser("SUPER_ADMIN"));
      const consultant = await createConsultant(admin, {
        name: "Check Person",
        phone: "+1 416 555 0103",
        email: "check@example.com",
        currency: "USD",
      });
      return { plan: await createPlan(admin, consultant.id, { label: "Check plan", instalments: [{ dueDate: "2026-02-01", amountCents: 1_000 }] }) };
    })();
    const id = plan.instalments[0].id;
    await expect(prisma.instalment.update({ where: { id }, data: { amountReceivedCents: -1 } })).rejects.toThrow();
    await expect(prisma.instalment.update({ where: { id }, data: { amountDueCents: -1 } })).rejects.toThrow();
    await expect(prisma.instalment.update({ where: { id }, data: { sequence: 0 } })).rejects.toThrow();
    await expect(prisma.paymentPlan.update({ where: { id: plan.id }, data: { totalAmountCents: -1 } })).rejects.toThrow();
  });
});
