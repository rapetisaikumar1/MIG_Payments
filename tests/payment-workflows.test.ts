import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { ValidationError } from "@/lib/errors";
import { writeOffCents } from "@/lib/closure";
import { isMonth, monthRange } from "@/lib/dates";
import { createConsultant } from "@/lib/services/consultants";
import { closePlanEarly, createPlan, updatePlan } from "@/lib/services/plans";
import { recordPayment } from "@/lib/services/payments";
import { getOverview, listMonthInstalments, listVerificationQueue, runReport } from "@/lib/queries";
import { asActor, makeUser, resetDb } from "./helpers";

beforeEach(async () => {
  await resetDb();
});

async function planFor(actor: ReturnType<typeof asActor>, label: string, rows: { dueDate: string; amountCents: number }[]) {
  const consultant = await createConsultant(actor, {
    name: `Workflow ${label}`,
    currency: "USD",
  });
  return createPlan(actor, consultant.id, { label, instalments: rows });
}

describe("schedule edits", () => {
  it("rejects the same instalment listed twice, so the plan total stays equal to the schedule", async () => {
    const admin = asActor(await makeUser("ADMIN", "wf-admin@example.com"));
    const plan = await planFor(admin, "Duplicate rows", [
      { dueDate: "2027-01-01", amountCents: 10_000 },
      { dueDate: "2027-02-01", amountCents: 20_000 },
    ]);
    const first = plan.instalments[0];
    await expect(
      updatePlan(admin, plan.id, {
        instalments: [
          { id: first.id, dueDate: first.dueDate, amountCents: 30_000 },
          { id: first.id, dueDate: first.dueDate, amountCents: 30_000 },
        ],
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const stored = await prisma.paymentPlan.findUniqueOrThrow({ where: { id: plan.id }, include: { instalments: true } });
    expect(stored.instalments).toHaveLength(2);
    expect(stored.totalAmountCents).toBe(stored.instalments.reduce((sum, row) => sum + row.amountDueCents, 0));
  });
});

describe("month parameter", () => {
  it("accepts only real calendar months", () => {
    expect(isMonth("2026-12")).toBe(true);
    expect(isMonth("2026-01")).toBe(true);
    for (const bad of ["2026-13", "2027-00", "0000-01", "2026-1", "202612", "2026-12-01"]) {
      expect(isMonth(bad)).toBe(false);
      expect(() => monthRange(bad)).toThrow();
    }
    expect(monthRange("2028-02")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
  });
});

describe("early closure write-off", () => {
  it("writes off the unpaid part of each instalment, and an overpaid one does not reduce it", async () => {
    expect(
      writeOffCents([
        { amountDueCents: 10_000, amountReceivedCents: 15_000 },
        { amountDueCents: 10_000, amountReceivedCents: 0 },
        { amountDueCents: 10_000, amountReceivedCents: 4_000 },
      ]),
    ).toBe(16_000);

    const admin = asActor(await makeUser("ADMIN", "wf-close@example.com"));
    const staff = asActor(await makeUser("ACCOUNTS_STAFF", "wf-close-staff@example.com"));
    const plan = await planFor(admin, "Overpaid then closed", [
      { dueDate: "2026-01-01", amountCents: 10_000 },
      { dueDate: "2026-02-01", amountCents: 10_000 },
    ]);
    await recordPayment(staff, plan.instalments[0].id, { amountReceived: "150.00", dateReceived: "2026-01-01" });
    const closed = await closePlanEarly(admin, plan.id, { reason: "SETTLEMENT", notes: "Agreed", closureDate: "2026-02-15" });
    // The figure the close dialog shows (writeOffCents) is what the closure records.
    expect(closed.writtenOffCents).toBe(writeOffCents(plan.instalments.map((row, index) => ({
      amountDueCents: row.amountDueCents,
      amountReceivedCents: index === 0 ? 15_000 : 0,
    }))));
    expect(closed.writtenOffCents).toBe(10_000);
  });
});

describe("overview and report counts", () => {
  it("counts the same payments as waiting for verification as the verification queue", async () => {
    const admin = asActor(await makeUser("ADMIN", "wf-count@example.com"));
    const staff = asActor(await makeUser("ACCOUNTS_STAFF", "wf-count-staff@example.com"));
    const open = await planFor(admin, "Still open", [{ dueDate: "2026-01-01", amountCents: 10_000 }]);
    const closing = await planFor(admin, "Closed with a pending receipt", [{ dueDate: "2026-01-01", amountCents: 10_000 }]);
    await recordPayment(staff, open.instalments[0].id, { amountReceived: "10.00", dateReceived: "2026-01-02" });
    await recordPayment(staff, closing.instalments[0].id, { amountReceived: "10.00", dateReceived: "2026-01-02" });
    await closePlanEarly(admin, closing.id, { reason: "JOB_LOSS", notes: "Lost the role", closureDate: "2026-02-01" });

    const [overview, queue] = await Promise.all([getOverview(), listVerificationQueue({})]);
    expect(queue.counts.PENDING).toBe(1);
    expect(overview.pendingVerification).toBe(queue.counts.PENDING);
  });

  it("leaves cancelled plans out of the missed report, like the overview", async () => {
    const admin = asActor(await makeUser("ADMIN", "wf-missed@example.com"));
    const live = await planFor(admin, "Live plan", [{ dueDate: "2026-01-01", amountCents: 10_000 }]);
    const cancelled = await planFor(admin, "Cancelled plan", [{ dueDate: "2026-01-01", amountCents: 10_000 }]);
    await updatePlan(admin, cancelled.id, { status: "CANCELLED" });

    const [report, overview] = await Promise.all([runReport({ view: "missed", basis: "due" }), getOverview()]);
    expect(report.rows.map((row) => row.planId)).toEqual([live.id]);
    expect(overview.missedCount).toBe(report.rows.length);
  });
});

describe("cancelled plans", () => {
  it("are left out of This month and every report view, but stay on the consultant", async () => {
    const admin = asActor(await makeUser("ADMIN", "wf-cancelled@example.com"));
    const staff = asActor(await makeUser("ACCOUNTS_STAFF", "wf-cancelled-staff@example.com"));
    const live = await planFor(admin, "Live plan", [{ dueDate: "2026-03-10", amountCents: 10_000 }]);
    const cancelled = await planFor(admin, "Cancelled plan", [{ dueDate: "2026-03-12", amountCents: 20_000 }]);
    await recordPayment(staff, cancelled.instalments[0].id, { amountReceived: "50.00", dateReceived: "2026-03-12" });
    await recordPayment(staff, live.instalments[0].id, { amountReceived: "100.00", dateReceived: "2026-03-10" });
    await updatePlan(admin, cancelled.id, { status: "CANCELLED" });

    const month = await listMonthInstalments("2026-03");
    expect(month.map((row) => row.planId)).toEqual([live.id]);

    for (const view of ["received", "all", "missed"] as const) {
      const report = await runReport({ view, basis: "due" });
      expect(report.rows.some((row) => row.planId === cancelled.id)).toBe(false);
    }
    const received = await runReport({ view: "received", basis: "received", from: "2026-03-01", to: "2026-03-31" });
    expect(received.totals.CAD.receivedCents + received.totals.USD.receivedCents).toBe(10_000);

    const plan = await prisma.paymentPlan.findUniqueOrThrow({ where: { id: cancelled.id } });
    expect(plan.status).toBe("CANCELLED");
  });
});
