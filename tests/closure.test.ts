import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { signSessionToken } from "@/lib/jwt";
import { ForbiddenError } from "@/lib/errors";
import { createConsultant } from "@/lib/services/consultants";
import { closePlanEarly, createPlan, reopenPlan } from "@/lib/services/plans";
import { recordPayment } from "@/lib/services/payments";
import { listMonthInstalments, listVerificationQueue, runReport } from "@/lib/queries";
import { POST as closeRoute } from "@/app/api/plans/[id]/close/route";
import { POST as reopenRoute } from "@/app/api/plans/[id]/reopen/route";

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => {
      const value = (globalThis as { __migToken?: string }).__migToken;
      return value ? { name: "mig_session", value } : undefined;
    },
    set: () => {},
    delete: () => {},
  }),
}));

async function resetDb() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE "PaymentProof", "AuditLog", "SyncJob", "Instalment", "PaymentPlan", "Consultant", "User", "SyncState" RESTART IDENTITY CASCADE`,
  );
}

async function makeUser(role: Role, email: string) {
  return prisma.user.create({
    data: { email, name: role, role, passwordHash: await bcrypt.hash("Testpass123", 4) },
  });
}

function asActor(user: { id: string; email: string; name: string; role: Role }) {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

beforeEach(async () => {
  await resetDb();
  (globalThis as { __migToken?: string }).__migToken = undefined;
});

async function openPlan(actor: ReturnType<typeof asActor>) {
  const consultant = await createConsultant(actor, {
    name: "Closure Person",
    phone: "+1 416 555 0190",
    email: `close-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`,
    currency: "CAD",
  });
  return createPlan(actor, consultant.id, {
    label: "Placement that ended",
    instalments: [
      { dueDate: "2026-01-01", amountCents: 10_000 },
      { dueDate: "2026-06-01", amountCents: 10_000 },
      { dueDate: "2026-12-01", amountCents: 10_000 },
    ],
  });
}

describe("early plan closure", () => {
  it("lets a manager close a plan and keeps staff from doing it", async () => {
    const manager = asActor(await makeUser("ACCOUNTS_MANAGER", "close-manager@example.com"));
    const staff = asActor(await makeUser("ACCOUNTS_STAFF", "close-staff@example.com"));
    const plan = await openPlan(manager);
    await recordPayment(staff, plan.instalments[0].id, {
      amountReceivedCents: 10_000,
      dateReceived: "2026-01-02",
    });
    await recordPayment(staff, plan.instalments[1].id, {
      amountReceivedCents: 4_000,
      dateReceived: "2026-06-03",
    });

    await expect(
      closePlanEarly(staff, plan.id, { reason: "JOB_LOSS", notes: "Contract ended", closureDate: "2026-10-01" }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    (globalThis as { __migToken?: string }).__migToken = await signSessionToken(staff);
    const denied = await closeRoute(
      new Request("http://localhost/api/plans/x/close", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "JOB_LOSS", notes: "Contract ended", closureDate: "2026-10-01" }),
      }),
      { params: Promise.resolve({ id: plan.id }) },
    );
    expect(denied.status).toBe(403);

    const closed = await closePlanEarly(manager, plan.id, {
      reason: "JOB_LOSS",
      notes: "The client ended the contract.",
      closureDate: "2026-10-01",
    });
    expect(closed.status).toBe("CLOSED_EARLY");
    expect(closed.writtenOffCents).toBe(16_000);
    expect(closed.instalments.map((row) => row.status)).toEqual(["PAID", "WAIVED", "WAIVED"]);
    expect(closed.instalments[1].amountReceivedCents).toBe(4_000);

    const missed = await runReport({ view: "missed", basis: "due" });
    expect(missed.rows.find((row) => row.planId === plan.id)).toBeUndefined();

    const month = await listMonthInstalments("2026-12");
    expect(month.find((row) => row.planId === plan.id)).toBeUndefined();

    const queue = await listVerificationQueue({ status: "PENDING" });
    const queued = queue.rows.filter((row) => row.planId === plan.id);
    expect(queued.map((row) => row.sequence)).toEqual([1]);

    const closedReport = await runReport({ view: "closed", basis: "due" });
    expect(closedReport.rows.filter((row) => row.planId === plan.id)).toHaveLength(3);
    expect(closedReport.totals.CAD.writtenOffCents).toBe(16_000);
    expect(closedReport.totals.USD.writtenOffCents).toBe(0);

    const audit = await prisma.auditLog.findFirst({ where: { entityId: plan.id, action: "CLOSE" } });
    expect(audit?.summary).toMatch(/Wrote off/);
  });

  it("lets only an admin reopen a closed plan and restores computed status", async () => {
    const manager = asActor(await makeUser("ACCOUNTS_MANAGER", "reopen-manager@example.com"));
    const admin = asActor(await makeUser("ADMIN", "reopen-admin@example.com"));
    const plan = await openPlan(manager);
    await closePlanEarly(manager, plan.id, {
      reason: "WRITE_OFF",
      notes: "Balance will not be collected.",
      closureDate: "2026-08-01",
    });
    await expect(reopenPlan(manager, plan.id, { reason: "The consultant found another role." })).rejects.toBeInstanceOf(
      ForbiddenError,
    );

    (globalThis as { __migToken?: string }).__migToken = await signSessionToken(manager);
    const denied = await reopenRoute(
      new Request("http://localhost/api/plans/x/reopen", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: "Should fail" }),
      }),
      { params: Promise.resolve({ id: plan.id }) },
    );
    expect(denied.status).toBe(403);

    const reopened = await reopenPlan(admin, plan.id, { reason: "Placement was reinstated." });
    expect(reopened.status).toBe("ACTIVE");
    expect(reopened.instalments.map((row) => row.status)).toEqual(["MISSED", "MISSED", "PENDING"]);
    const audit = await prisma.auditLog.findFirst({ where: { entityId: plan.id, action: "REOPEN" } });
    expect(audit?.actorId).toBe(admin.id);
  });
});
