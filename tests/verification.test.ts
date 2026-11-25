import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { signSessionToken } from "@/lib/jwt";
import { ForbiddenError } from "@/lib/errors";
import { createConsultant } from "@/lib/services/consultants";
import { createPlan } from "@/lib/services/plans";
import { recordPayment } from "@/lib/services/payments";
import { addProofs } from "@/lib/services/proofs";
import { verifyPayment } from "@/lib/services/verification";
import { runReport } from "@/lib/queries";
import { solidPng } from "@/lib/storage/solid-png";
import { POST as verifyRoute } from "@/app/api/instalments/[id]/verification/route";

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
  process.env.ALLOW_MANAGER_SELF_VERIFICATION = "false";
  (globalThis as { __migToken?: string }).__migToken = undefined;
});

async function planFor(actor: ReturnType<typeof asActor>) {
  const consultant = await createConsultant(actor, {
    name: "Verify Person",
    phone: "+1 416 555 0108",
    email: `${actor.role.toLowerCase()}-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`,
    currency: "USD",
  });
  return createPlan(actor, consultant.id, {
    label: "Verification placement",
    instalments: [{ dueDate: "2026-01-15", amountCents: 10_000 }],
  });
}

describe("payment verification", () => {
  it("starts recorded payments as pending and blocks staff from confirming", async () => {
    const manager = asActor(await makeUser("ACCOUNTS_MANAGER", "verify-manager@example.com"));
    const staff = asActor(await makeUser("ACCOUNTS_STAFF", "verify-staff@example.com"));
    const plan = await planFor(manager);
    const recorded = await recordPayment(staff, plan.instalments[0].id, {
      amountReceivedCents: 10_000,
      dateReceived: "2026-01-16",
      method: "EFT",
    });
    expect(recorded.verificationStatus).toBe("PENDING");
    expect(recorded.recordedById).toBe(staff.id);

    await expect(verifyPayment(staff, plan.instalments[0].id, { decision: "confirm" })).rejects.toBeInstanceOf(ForbiddenError);

    (globalThis as { __migToken?: string }).__migToken = await signSessionToken(staff);
    const response = await verifyRoute(
      new Request("http://localhost/api/instalments/x/verification", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision: "confirm" }),
      }),
      { params: Promise.resolve({ id: plan.instalments[0].id }) },
    );
    expect(response.status).toBe(403);
  });

  it("lets a manager confirm someone else's payment, not their own, unless the setting allows it", async () => {
    const manager = asActor(await makeUser("ACCOUNTS_MANAGER", "self-manager@example.com"));
    const staff = asActor(await makeUser("ACCOUNTS_STAFF", "self-staff@example.com"));
    const admin = asActor(await makeUser("ADMIN", "self-admin@example.com"));
    const plan = await planFor(manager);
    await recordPayment(staff, plan.instalments[0].id, {
      amountReceivedCents: 4_000,
      dateReceived: "2026-01-20",
    });
    const confirmed = await verifyPayment(manager, plan.instalments[0].id, { decision: "confirm" });
    expect(confirmed.verificationStatus).toBe("CONFIRMED");
    expect(confirmed.verifiedById).toBe(manager.id);

    const ownPlan = await planFor(admin);
    await recordPayment(manager, ownPlan.instalments[0].id, {
      amountReceivedCents: 10_000,
      dateReceived: "2026-01-20",
    });
    await expect(verifyPayment(manager, ownPlan.instalments[0].id, { decision: "confirm" })).rejects.toBeInstanceOf(ForbiddenError);

    process.env.ALLOW_MANAGER_SELF_VERIFICATION = "true";
    const allowed = await verifyPayment(manager, ownPlan.instalments[0].id, { decision: "confirm" });
    expect(allowed.verificationStatus).toBe("CONFIRMED");
    process.env.ALLOW_MANAGER_SELF_VERIFICATION = "false";

    const adminPlan = await planFor(admin);
    await recordPayment(admin, adminPlan.instalments[0].id, {
      amountReceivedCents: 10_000,
      dateReceived: "2026-01-21",
    });
    const adminConfirmed = await verifyPayment(admin, adminPlan.instalments[0].id, { decision: "confirm" });
    expect(adminConfirmed.verificationStatus).toBe("CONFIRMED");
  });

  it("sends a confirmed payment back to pending when it is edited, and rejects with a reason", async () => {
    const manager = asActor(await makeUser("ACCOUNTS_MANAGER", "edit-manager@example.com"));
    const staff = asActor(await makeUser("ACCOUNTS_STAFF", "edit-staff@example.com"));
    const plan = await planFor(manager);
    await recordPayment(staff, plan.instalments[0].id, {
      amountReceivedCents: 10_000,
      dateReceived: "2026-01-18",
    });
    await verifyPayment(manager, plan.instalments[0].id, { decision: "confirm" });
    const edited = await recordPayment(staff, plan.instalments[0].id, {
      amountReceivedCents: 8_000,
      dateReceived: "2026-01-18",
    });
    expect(edited.verificationStatus).toBe("PENDING");
    expect(edited.verifiedById).toBeNull();

    await expect(verifyPayment(manager, plan.instalments[0].id, { decision: "reject" })).rejects.toThrow(/reason/i);
    const rejected = await verifyPayment(manager, plan.instalments[0].id, {
      decision: "reject",
      reason: "Screenshot does not match the amount",
    });
    expect(rejected.verificationStatus).toBe("REJECTED");
    expect(rejected.rejectionReason).toMatch(/Screenshot/);

    const audit = await prisma.auditLog.findMany({ where: { entityId: plan.instalments[0].id } });
    expect(audit.some((entry) => entry.action === "CONFIRM")).toBe(true);
    expect(audit.some((entry) => entry.action === "REJECT")).toBe(true);
    expect(audit.some((entry) => entry.summary.includes("pending verification again"))).toBe(true);
  });

  it("stores a validated screenshot and splits confirmed and unverified totals", async () => {
    const manager = asActor(await makeUser("ACCOUNTS_MANAGER", "proof-manager@example.com"));
    const staff = asActor(await makeUser("ACCOUNTS_STAFF", "proof-staff@example.com"));
    const plan = await planFor(manager);
    await recordPayment(staff, plan.instalments[0].id, {
      amountReceivedCents: 10_000,
      dateReceived: "2026-01-15",
    });
    await addProofs(staff, plan.instalments[0].id, [
      { bytes: solidPng(), declaredType: "image/png", originalName: "wire.png" },
    ]);
    await expect(
      addProofs(staff, plan.instalments[0].id, [{ bytes: Buffer.from("nope"), declaredType: "image/png", originalName: "bad.png" }]),
    ).rejects.toThrow(/PNG, JPG/);
    const proofs = await prisma.paymentProof.findMany({ where: { instalmentId: plan.instalments[0].id } });
    expect(proofs).toHaveLength(1);

    await verifyPayment(manager, plan.instalments[0].id, { decision: "confirm" });
    const second = await createPlan(manager, (await prisma.consultant.findFirstOrThrow()).id, {
      label: "Second",
      instalments: [{ dueDate: "2026-01-20", amountCents: 5_000 }],
    });
    await recordPayment(staff, second.instalments[0].id, {
      amountReceivedCents: 5_000,
      dateReceived: "2026-01-20",
    });
    const report = await runReport({ view: "received", basis: "received", from: "2026-01-01", to: "2026-01-31" });
    expect(report.totals.USD.confirmedCents).toBe(10_000);
    expect(report.totals.USD.unverifiedCents).toBe(5_000);
    expect(report.totals.CAD.confirmedCents).toBe(0);
  });
});
