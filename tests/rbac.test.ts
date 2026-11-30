import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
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
import { asActor, makeUser, resetDb, setToken, systemRole, signInAs } from "./helpers";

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

beforeEach(async () => {
  await resetDb();
  setToken(undefined);
});

describe("server-side RBAC", () => {
  it("blocks staff and viewers from creating consultants and changing plan totals", async () => {
    const manager = await makeUser("ADMIN");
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

  it("lets only user managers create users", async () => {
    const admin = await makeUser("SUPER_ADMIN", "admin@example.com");
    const manager = await makeUser("ADMIN", "manager@example.com");
    const staffRole = await systemRole("ACCOUNTS_STAFF");
    await expect(
      createUser(asActor(manager), {
        name: "New Staff",
        email: "new.staff@example.com",
        roleId: staffRole.id,
        password: "Startpass123",
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    const created = await createUser(asActor(admin), {
      name: "New Staff",
      email: "new.staff@example.com",
      roleId: staffRole.id,
      password: "Startpass123",
    });
    expect(created.role).toMatchObject({ key: "ACCOUNTS_STAFF", name: "Accounts Staff" });
    expect(created.mustChangePassword).toBe(true);
  });

  it("enforces the same rules on the HTTP handlers", async () => {
    const manager = await makeUser("ADMIN", "route-manager@example.com");
    const staff = await makeUser("ACCOUNTS_STAFF", "route-staff@example.com");
    const viewer = await makeUser("VIEWER", "route-viewer@example.com");
    const admin = await makeUser("SUPER_ADMIN", "route-admin@example.com");

    await signInAs(staff);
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

    await signInAs(manager);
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

    await signInAs(staff);
    const deniedPlan = await patchPlanRoute(
      new Request("http://localhost/api/plans/" + plan.id, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label: "Tampered total" }),
      }),
      { params: Promise.resolve({ id: plan.id }) },
    );
    expect(deniedPlan.status).toBe(403);

    await signInAs(viewer);
    const deniedPayment = await patchInstalmentRoute(
      new Request("http://localhost/api/instalments/" + plan.instalments[0].id, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amountReceivedCents: 5_000, dateReceived: "2020-03-02" }),
      }),
      { params: Promise.resolve({ id: plan.instalments[0].id }) },
    );
    expect(deniedPayment.status).toBe(403);

    await signInAs(staff);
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

    await signInAs(manager);
    const deniedInvite = await createUserRoute(
      new Request("http://localhost/api/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Nope",
          email: "nope@example.com",
          roleId: (await systemRole("VIEWER")).id,
          password: "Startpass123",
        }),
      }),
    );
    expect(deniedInvite.status).toBe(403);

    await signInAs(admin);
    const invited = await createUserRoute(
      new Request("http://localhost/api/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Invited Viewer",
          email: "invited.viewer@example.com",
          roleId: (await systemRole("VIEWER")).id,
          password: "Startpass123",
        }),
      }),
    );
    expect(invited.status).toBe(201);
  });

  it("totals USD and CAD separately in reports", async () => {
    const manager = await makeUser("ADMIN", "totals@example.com");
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
