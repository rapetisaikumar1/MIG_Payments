import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { signSessionToken } from "@/lib/jwt";
import { ForbiddenError } from "@/lib/errors";
import { createConsultant } from "@/lib/services/consultants";
import { createPlan, deletePlan, updatePlan } from "@/lib/services/plans";
import { recordPayment } from "@/lib/services/payments";
import { createUser } from "@/lib/services/users";
import { runReport } from "@/lib/queries";
import { POST as createConsultantRoute } from "@/app/api/consultants/route";
import { PATCH as patchInstalmentRoute } from "@/app/api/instalments/[id]/route";
import { PATCH as patchPlanRoute } from "@/app/api/plans/[id]/route";
import { POST as createUserRoute } from "@/app/api/users/route";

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

async function makeUser(role: Role, email = `${role.toLowerCase()}@example.com`) {
  return prisma.user.create({
    data: {
      email,
      name: role,
      role,
      passwordHash: await bcrypt.hash("Testpass123", 4),
    },
  });
}

function asActor(user: { id: string; email: string; name: string; role: Role }) {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

async function useSession(user: { id: string; email: string; name: string; role: Role }) {
  (globalThis as { __migToken?: string }).__migToken = await signSessionToken(asActor(user));
}

beforeEach(async () => {
  await resetDb();
  (globalThis as { __migToken?: string }).__migToken = undefined;
});

describe("server-side RBAC", () => {
  it("blocks staff and viewers from creating consultants and changing plan totals", async () => {
    const manager = await makeUser("ACCOUNTS_MANAGER");
    const staff = await makeUser("ACCOUNTS_STAFF");
    const viewer = await makeUser("VIEWER");
    const consultant = await createConsultant(asActor(manager), {
      name: "Test Consultant",
      phone: "+1 416 555 0100",
      email: "test.consultant@example.com",
      currency: "USD",
    });
    await expect(
      createConsultant(asActor(staff), {
        name: "Blocked",
        phone: "+1 416 555 0101",
        email: "blocked@example.com",
        currency: "CAD",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    const plan = await createPlan(asActor(manager), consultant.id, {
      label: "Test placement",
      instalments: [
        { dueDate: "2020-01-15", amountCents: 10_000 },
        { dueDate: "2099-06-15", amountCents: 10_000 },
      ],
    });

    await expect(
      updatePlan(asActor(staff), plan.id, {
        instalments: plan.instalments.map((row) => ({
          id: row.id,
          dueDate: row.dueDate,
          amountCents: 1,
        })),
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deletePlan(asActor(staff), plan.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      recordPayment(asActor(viewer), plan.instalments[0].id, {
        amountReceivedCents: 10_000,
        dateReceived: "2020-01-20",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    const recorded = await recordPayment(asActor(staff), plan.instalments[0].id, {
      amountReceivedCents: 4_000,
      dateReceived: "2020-02-01",
      method: "EFT",
    });
    expect(recorded.status).toBe("MISSED");
    expect(recorded.amountReceivedCents).toBe(4_000);

    const unchanged = await prisma.instalment.findUniqueOrThrow({ where: { id: plan.instalments[0].id } });
    expect(unchanged.amountDueCents).toBe(10_000);
  });

  it("lets only admins invite users", async () => {
    const admin = await makeUser("ADMIN", "admin@example.com");
    const manager = await makeUser("ACCOUNTS_MANAGER", "manager@example.com");
    await expect(
      createUser(asActor(manager), {
        name: "New Staff",
        email: "new.staff@example.com",
        role: "ACCOUNTS_STAFF",
        password: "Startpass123",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    const created = await createUser(asActor(admin), {
      name: "New Staff",
      email: "new.staff@example.com",
      role: "ACCOUNTS_STAFF",
      password: "Startpass123",
    });
    expect(created.role).toBe("ACCOUNTS_STAFF");
  });

  it("enforces the same rules on the HTTP handlers", async () => {
    const manager = await makeUser("ACCOUNTS_MANAGER", "route-manager@example.com");
    const staff = await makeUser("ACCOUNTS_STAFF", "route-staff@example.com");
    const viewer = await makeUser("VIEWER", "route-viewer@example.com");
    const admin = await makeUser("ADMIN", "route-admin@example.com");

    await useSession(staff);
    const deniedCreate = await createConsultantRoute(
      new Request("http://localhost/api/consultants", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Should Fail",
          phone: "+1 416 555 0199",
          email: "fail@example.com",
          currency: "CAD",
        }),
      }),
    );
    expect(deniedCreate.status).toBe(403);

    await useSession(manager);
    const createdResponse = await createConsultantRoute(
      new Request("http://localhost/api/consultants", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Route Consultant",
          phone: "+1 416 555 0180",
          email: "route.consultant@example.com",
          currency: "CAD",
        }),
      }),
    );
    expect(createdResponse.status).toBe(201);
    const created = (await createdResponse.json()) as { id: string };
    const plan = await createPlan(asActor(manager), created.id, {
      label: "Route plan",
      instalments: [{ dueDate: "2020-03-01", amountCents: 5_000 }],
    });

    await useSession(staff);
    const deniedPlan = await patchPlanRoute(
      new Request("http://localhost/api/plans/" + plan.id, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label: "Tampered total" }),
      }),
      { params: Promise.resolve({ id: plan.id }) },
    );
    expect(deniedPlan.status).toBe(403);

    await useSession(viewer);
    const deniedPayment = await patchInstalmentRoute(
      new Request("http://localhost/api/instalments/" + plan.instalments[0].id, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amountReceivedCents: 5_000, dateReceived: "2020-03-02" }),
      }),
      { params: Promise.resolve({ id: plan.instalments[0].id }) },
    );
    expect(deniedPayment.status).toBe(403);

    await useSession(staff);
    const paid = await patchInstalmentRoute(
      new Request("http://localhost/api/instalments/" + plan.instalments[0].id, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amountReceived: "25.00", dateReceived: "2020-04-01", method: "Cheque" }),
      }),
      { params: Promise.resolve({ id: plan.instalments[0].id }) },
    );
    expect(paid.status).toBe(200);
    const body = (await paid.json()) as { status: string; amountReceivedCents: number };
    expect(body.status).toBe("MISSED");
    expect(body.amountReceivedCents).toBe(2500);

    await useSession(manager);
    const deniedInvite = await createUserRoute(
      new Request("http://localhost/api/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Nope",
          email: "nope@example.com",
          role: "VIEWER",
          password: "Startpass123",
        }),
      }),
    );
    expect(deniedInvite.status).toBe(403);

    await useSession(admin);
    const invited = await createUserRoute(
      new Request("http://localhost/api/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Invited Viewer",
          email: "invited.viewer@example.com",
          role: "VIEWER",
          password: "Startpass123",
        }),
      }),
    );
    expect(invited.status).toBe(201);
  });

  it("totals USD and CAD separately in reports", async () => {
    const manager = await makeUser("ACCOUNTS_MANAGER", "totals@example.com");
    const usd = await createConsultant(asActor(manager), {
      name: "USD Person",
      phone: "+1 212 555 0100",
      email: "usd.person@example.com",
      currency: "USD",
    });
    const cad = await createConsultant(asActor(manager), {
      name: "CAD Person",
      phone: "+1 416 555 0102",
      email: "cad.person@example.com",
      currency: "CAD",
    });
    const usdPlan = await createPlan(asActor(manager), usd.id, {
      label: "USD plan",
      instalments: [{ dueDate: "2026-01-01", amountCents: 10_000 }],
    });
    const cadPlan = await createPlan(asActor(manager), cad.id, {
      label: "CAD plan",
      instalments: [{ dueDate: "2026-01-01", amountCents: 25_000 }],
    });
    await recordPayment(asActor(manager), usdPlan.instalments[0].id, {
      amountReceivedCents: 10_000,
      dateReceived: "2026-01-05",
    });
    await recordPayment(asActor(manager), cadPlan.instalments[0].id, {
      amountReceivedCents: 25_000,
      dateReceived: "2026-01-05",
    });
    const report = await runReport({ view: "received", basis: "received", from: "2026-01-01", to: "2026-01-31" });
    expect(report.totals.USD.receivedCents).toBe(10_000);
    expect(report.totals.CAD.receivedCents).toBe(25_000);
    expect(report.totals.USD.receivedCents + report.totals.CAD.receivedCents).not.toBe(report.totals.USD.receivedCents);
  });
});
